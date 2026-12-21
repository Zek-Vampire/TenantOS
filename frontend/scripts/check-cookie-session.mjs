import {createServer as http} from 'node:http';
import {createServer as vite} from 'vite';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
// Loopback HTTP server only. Browser code never handles the cookie value.
const sessions = new Map();
const calls = [];
let serial = 0;
let rejectProfile = false;
let failLogout = false;
let rotationBarrier;
const fixture = http(async (req,res) => {
  const slug = req.headers.host.split('.')[0];
  const op = req.url.split('/').pop();
  calls.push([slug,op]);
  let body = '';
  for await (const chunk of req) body += chunk;
  res.setHeader('Content-Type','application/json');
  function send(data,status = 200) {
    res.statusCode = status;
    res.end(JSON.stringify(status === 200 ? {success:true,data} : {success:false,error:{code:'UNAUTHORIZED'}}));
  }
  if (req.headers.host !== slug+'.tenantos.local' || !['acme','globex'].includes(slug)) return send(null,400);
  if (op === 'tenant') return send({slug,name:slug,status:'active'});
  if (req.method === 'POST' && req.headers.origin !== 'http://'+slug+'.localhost:3197') return send(null,403);
  const session = sessions.get(slug);
  const user = {id:slug,email:slug+'@example.test',role:'member'};
  const attributes = '; Path=/api/v1/auth; HttpOnly; SameSite=Lax';
  const matches = session && req.headers.cookie === session.cookie;
  if (op === 'login' || op === 'refresh') {
    if (req.headers.authorization || req.method !== 'POST') return send(null,400);
    if (op === 'refresh' && (!matches || body !== '{}')) return send(null,401);
    if (op === 'refresh') await rotationBarrier;
    const accessToken = 'access-'+(++serial);
    const cookie = 'tenantos_refresh=synthetic-'+serial;
    sessions.set(slug,{cookie,accessToken});
    res.setHeader('Set-Cookie',cookie+attributes);
    return send({accessToken,expiresIn:60,tokenType:'Bearer',...(op === 'login' && {user})});
  }
  if (!session || req.headers.authorization !== 'Bearer '+session.accessToken) return send(null,401);
  if (op === 'me') {
    if (rejectProfile) {
      rejectProfile = false;
      return send(null,401);
    }
    return send(user);
  }
  if (op === 'logout' && matches && !body && req.method === 'POST') {
    if (failLogout) return send(null,503);
    sessions.delete(slug);
    res.setHeader('Set-Cookie','tenantos_refresh=; Max-Age=0'+attributes);
    return send({loggedOut:true});
  }
  send(null,400);
});
await new Promise(resolve=>fixture.listen(0,'127.0.0.1',resolve));
Object.assign(process.env,{VITE_APP_BASE_DOMAIN:'tenantos.local',VITE_USE_MOCKS:'false',VITE_ENABLE_LIVE_AUTH:'true',VITE_API_BASE_URL:'/api/v1',VITE_DEV_API_TARGET:'http://127.0.0.1:'+fixture.address().port});
let server,browser;
try{
  server=await vite({logLevel:'error',server:{host:'localhost',port:3197,strictPort:true,hmr:false}});
  await server.listen();
  browser=await chromium.launch();
  const context = await browser.newContext();
  const p = await context.newPage();
  p.setDefaultTimeout(10000);
  await context.route('**/*',route=>new URL(route.request().url()).hostname.endsWith('.localhost')?route.continue():route.abort());
  await p.clock.install();
  const visit = slug => p.goto('http://'+slug+'.localhost:3197/dashboard');
  const verify = p.getByRole('button',{name:'Verify profile'});
  const signOut = () => p.click('#app-sidebar [aria-label="Sign out"]');
  const anonymous = () => p.locator('#login-email').waitFor();
  const login = async slug => {
    await anonymous();
    await p.fill('#login-email',slug+'@example.test');
    await p.fill('#login-password','synthetic');
    await p.click('button[type=submit]');
    await verify.waitFor();
  };
  await visit('acme');
  await login('acme');
  await p.reload();
  await verify.waitFor();
  assert.deepEqual(calls.map(c=>c[1]).filter(op=>op !== 'tenant'),['refresh','login','refresh','me']);
  rejectProfile = true;
  await verify.click();
  await p.getByText('Profile verified.').waitFor();
  assert.deepEqual(calls.slice(-3).map(c=>c[1]),['me','refresh','me']);
  // Hold timer-driven rotation while a manual profile GET joins it.
  let release;
  rotationBarrier = new Promise(resolve => { release = resolve; });
  const start = calls.length;
  const rotating = p.waitForRequest(r => r.url().endsWith('/refresh'));
  await p.clock.fastForward(61000);
  await rotating;
  await verify.click();
  await p.getByText('Verifying...').waitFor();
  release();
  await p.getByText('Profile verified.').waitFor();
  assert.deepEqual(calls.slice(start).map(c=>c[1]),['refresh','me']);
  await visit('globex');
  await login('globex');
  for (const slug of ['acme','globex']) {
    await visit(slug);
    await verify.waitFor();
    await p.getByText(new RegExp(slug+'@example.test.*member')).waitFor();
  }
  failLogout = true;
  await signOut();
  await p.getByText(/Signed out locally/).waitFor();
  const before = calls.length;
  await p.reload();
  await anonymous();
  assert.ok(calls.slice(before).every(([slug,op])=>slug === 'globex' && op === 'tenant'));
  failLogout = false;
  await visit('acme');
  await verify.waitFor();
  await signOut();
  await p.getByText('Signed out on the server.').waitFor();
  await p.reload();
  await anonymous();
  // Another tab has no sign-out marker. The server must see no cookie.
  const tab = await p.context().newPage();
  let cleared = false;
  fixture.on('request',req=>{
    if (req.url.endsWith('/refresh')) cleared = !req.headers.cookie;
  });
  await tab.goto('http://acme.localhost:3197/dashboard');
  await tab.locator('#login-email').waitFor();
  assert.ok(cleared);
  console.log('Chromium HTTP cookie rotation, reload, profile retry, expiry, tenant isolation and logout passed');
}finally{await browser?.close();await server?.close(); fixture.close()}
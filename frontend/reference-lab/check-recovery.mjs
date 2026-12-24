import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium } from 'playwright';

// Run against the mock build produced by ui:screenshots.
const server = await preview({ preview: {
  host: 'localhost', port: 3198, strictPort: true, allowedHosts: ['.localhost', 'localhost'],
} });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) &&
      !url.pathname.startsWith('/api/') ? route.continue() : route.abort();
  });
  const visible = selector => page.locator(selector).first().waitFor({ state: 'visible' });
  const signIn = async email => {
    await page.fill('#login-email', email);
    await page.fill('#login-password', 'demo-password');
    await page.click('button[type=submit]');
    await visible('#app-sidebar');
  };
  const dir='../docs/TenantOS-Kit/evidence/application/'
  await mkdir(dir,{recursive:true})
  const results=[]
  page.on('console', m=>{if(m.type()==='error')errors.push('console error')})
  await page.clock.setFixedTime(new Date('2026-12-21T12:00:00Z'))
  for(const slug of ['acme','globex']){
    const base='http://'+slug+'.localhost:3198'
    await page.goto(base+'/dashboard')
    await visible('#login-email')
    await signIn('admin@'+slug+'.tenantos.local')


    errors.length=0
    let aborted=0
    let chunk
    const release=await page.locator('script[src*="/assets/index-"]').first().getAttribute('src')
    assert.match(release,/^\/assets\/index-[a-zA-Z0-9_-]+\.js$/)
    await page.route('**/UsersPage-*.js',route=>{
      chunk=new URL(route.request().url()).pathname
      assert.match(chunk,/^\/assets\/UsersPage-[a-zA-Z0-9_-]+\.js$/)
      aborted++
      return route.abort()
    },{times:1})
    await page.goto(base+'/users')
    await page.getByRole('button',{name:'Reload page'}).waitFor()
    assert.equal(aborted,1)
    assert.ok(await page.locator('#app-sidebar').isVisible())
    assert.equal(await page.locator('tbody').count(),0)
    await page.screenshot({path:dir+slug+'-recovery.png'})
    if(slug==='acme'){
      await page.getByRole('button',{name:'Reload page'}).click()
      await visible('tbody tr')
    }else{
      await page.getByRole('link',{name:'Dashboard',exact:true}).click()
      await visible('.chart')
    }
    assert.equal(await page.getByRole('button',{name:'Reload page'}).count(),0)
    assert.equal(new URL(page.url()).origin,base)
    const recovered=new URL(page.url()).pathname
    assert.equal(recovered,slug==='acme'?'/users':'/dashboard')
    assert.ok(errors.every(e=>e==='console error'))
    results.push({release,chunk,route:'/users',aborted,recovered,expectedConsoleErrors:errors.length})
  }
  await writeFile(dir+'recovery.json',JSON.stringify(results,null,2))
  console.log(results)
}finally{
  await browser?.close()
  server.httpServer.close()
}

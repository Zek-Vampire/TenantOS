import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium } from 'playwright';

// Run against the mock build produced by ui:screenshots.
const server = await preview({ preview: {
  host: 'localhost', port: 3203, strictPort: true, allowedHosts: ['.localhost', 'localhost'],
} });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({hasTouch:true,reducedMotion:"reduce"});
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
  const results=[],navigation=[]
  page.on('console', m=>{if(m.type()==='error')errors.push('console error')})
  await page.clock.setFixedTime(new Date('2026-12-21T12:00:00Z'))
  for(const slug of ['acme','globex']){
    const base='http://'+slug+'.localhost:3203'
    await page.goto(base+'/dashboard')
    await visible('#login-email')
    await signIn('admin@'+slug+'.tenantos.local')


    if(slug==='globex')await page.getByRole('button',{name:/Switch to .* theme/}).tap()
    for(const route of ['dashboard','users','settings','roles','billing']){
      await page.goto(base+'/'+route)
      await visible('main .page')
      await page.waitForFunction(()=>!document.querySelector('.skeleton,.state__spinner'))
      if(route==='settings')await page.fill('#brand-name','Mitarbeiterverwaltung und Zugriffsberechtigungen für Forschungsstandorte')
      if(route==='users')await page.locator('.user-cell__name').first().evaluate(el=>el.textContent='Alexandria van der Forschungsgemeinschaft'.repeat(3))
      for(const [width,height,scale] of [[320,720,100],[390,844,100],[844,390,100],[768,900,100],[640,450,200],[1440,900,100],[1920,1080,100]]){
        await page.setViewportSize({width,height})
        const issues=await page.evaluate(async scale=>{
          document.documentElement.style.fontSize=scale+'%'
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
          const problems=[...document.querySelectorAll('main,main .page,main .card,main button,main .field,main h2,main .btn,main .usage-data')].filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+2)
          if(document.documentElement.scrollWidth>innerWidth)problems.push(document.documentElement)
          return problems.map(el=>el.className||el.tagName)
        },scale)
        if(issues.length)console.log(slug,route,width,issues)
        results.push({slug,route,width,height,scale,issues})
        if(scale===200)await page.screenshot({path:dir+slug+'-'+route+'-enlarged.png',fullPage:true})
      }
    }
  }
  await writeFile(dir+'reflow.json',JSON.stringify(results,null,2))
  assert.deepEqual(errors,[])
  assert.equal(results.filter(r=>r.issues.length).length,0)
  console.log(results.length,'layouts passed')
}finally{await browser?.close();await server.httpServer.close()}

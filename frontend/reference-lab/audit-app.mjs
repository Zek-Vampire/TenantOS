import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium } from 'playwright';

// Run against the mock build produced by ui:screenshots.
const server = await preview({ preview: {
  host: 'localhost', port: 3194, strictPort: true, allowedHosts: ['.localhost', 'localhost'],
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
  const results=[],navigation=[]
  page.on('console', m=>{if(m.type()==='error')errors.push('console error')})
  await page.clock.setFixedTime(new Date('2026-12-21T12:00:00Z'))
  for(const slug of ['acme','globex']){
    const base='http://'+slug+'.localhost:3194'
    await page.goto(base+'/dashboard')
    await visible('#login-email')
    await signIn('admin@'+slug+'.tenantos.local')
    for (const route of ['dashboard','users','settings','roles','billing']){
      const start=performance.now()
      await page.goto(base+'/'+route)
      await visible('main')
      await page.waitForFunction(()=>!document.querySelector('.skeleton,.state__spinner'))
      const ms=Math.round(performance.now()-start)
      for(const width of [320,390,768,1440]){
        await page.setViewportSize({width,height:900})
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),route)
        const links=await page.locator('a:visible').evaluateAll(nodes=>nodes.map(a=>({
          label:a.getAttribute('aria-label')||a.textContent.trim(),href:a.getAttribute('href')
        })))
        for(const {href,label} of links){
          assert.ok(label&&href&&href!=='#',JSON.stringify({route,href,label}))
          const url=new URL(href,page.url())
          if(label.startsWith('Switch workspace.')){
            assert.equal(url.href,'http://localhost:3194/')
            continue
          }
          assert.equal(url.origin,base)
          if(href.startsWith('#'))assert.ok(await page.locator(href).count(),href)
          else assert.ok(['/dashboard','/users','/settings','/roles','/billing'].includes(url.pathname),href)
        }
        for(const role of ['button','link','textbox','combobox']){
          const unnamed=page.getByRole(role,{name:'',exact:true})
          assert.equal(await unnamed.count(),0,[slug,route,width,role].join(' '))
        }
        navigation.push({slug,route,width,links})
        if(width!==320)await page.screenshot({path:dir+slug+'-'+route+'-'+width+'.png'})
      }
      results.push({slug,route,ms})
      if(route==='dashboard'){
        const picker=page.getByLabel('Usage window')
        await picker.selectOption('week')
        assert.equal(await page.locator('.chart circle').count(),7)
        await page.locator('.usage-data summary').press('Enter')
        assert.equal(await page.locator('.usage-data tbody tr').count(),7)
        await picker.selectOption('all')
        assert.ok(await page.locator('.usage-data tbody tr').count()>7)
        await page.locator('.usage-data summary').press('Enter')
      }
      if(route==='users'){
        await page.fill('[aria-label="Search users"]','unknown@invalid.test')
        await page.getByText('No users match these filters').waitFor()
        await page.getByText('Show all members').click()
        await visible('[aria-label="Search users"]:focus')
      }
      if(route==='settings'){
        await page.fill('#brand-name','North Coast Design and Research Studio')
        await page.getByText('Unsaved changes', { exact: true }).waitFor()
        await page.getByText('Reset draft').click()
      }
    }
    await page.getByRole('button',{name:/Switch to .* theme/}).click()
    await page.screenshot({path:dir+slug+'-dark.png'})
  }
  assert.deepEqual(errors,[])
  await writeFile(dir+'run.json',JSON.stringify({results,errors,navigation},null,2))
  console.log('PASS two tenants, five routes, four widths, filter and draft recovery')
}finally{
  await browser?.close()
  server.httpServer.close()
}

import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium } from 'playwright';

// Run against the mock build produced by ui:screenshots.
const server = await preview({ preview: {
  host: 'localhost', port: 3208, strictPort: true, allowedHosts: ['.localhost', 'localhost'],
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
    const base='http://localhost:3208'
    await page.setViewportSize({width:1440,height:880})
    await page.goto(base+'/dashboard?tenant='+slug)
    await visible('#login-email')
    await signIn((slug==='acme'?'admin@':'viewer@')+slug+'.tenantos.local')


    const trigger=page.getByRole('button',{name:'Find a page'})
    const input=page.getByRole('combobox',{name:'Search pages'})
    await trigger.press('Enter')
    await input.press('Escape')
    assert.ok(await trigger.evaluate(b=>document.activeElement===b))
    await page.keyboard.press('Control+k')
    await input.fill('billing')
    assert.equal(await page.getByRole('listbox').getByRole('option').count(),slug==='acme'?1:0)
    if(slug==='globex')await page.getByText(/No matching pages/).waitFor()
    await input.fill('')
    await input.press('ArrowDown')
    await input.press('Enter')
    await page.waitForURL(base+'/users?tenant='+slug)
    await page.getByLabel('Search users').waitFor()
    assert.equal(await page.getByRole('navigation',{name:'Breadcrumb'}).locator('a').getAttribute('href'),'/dashboard?tenant='+slug)
    for(const width of [1440,320]){
      await page.setViewportSize({width,height:820})
      await trigger.click()
      await input.waitFor()
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      await page.getByRole('dialog').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)))
      await page.screenshot({path:dir+slug+'-jump-'+width+'.png'})
      await input.press('Escape')
    }
    assert.deepEqual(errors,[])
    results.push({slug,permissions:true,shortcut:true,navigation:true,return:true})
  }
  await writeFile(dir+'jump.json',JSON.stringify(results,null,2))
  console.log(results)
}finally{await browser?.close();await server.httpServer.close()}

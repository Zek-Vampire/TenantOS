import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium } from 'playwright';

// Run against the mock build produced by ui:screenshots.
const server = await preview({ preview: {
  host: 'localhost', port: 3199, strictPort: true, allowedHosts: ['.localhost', 'localhost'],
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
    const base=slug==='acme'?'http://acme.localhost:3199':'http://localhost:3199'
    const query=slug==='globex'?'?tenant=globex':''
    await page.goto(base+'/dashboard'+query)
    await visible('#login-email')
    await signIn('admin@'+slug+'.tenantos.local')


    await page.goto(base+'/users'+query)
    await visible('.user-cell__name')
    const names=()=>page.locator('.user-cell__name').allTextContents()
    const original=await names()
    const order=page.getByLabel('Sort members')
    const sorted=original.slice().sort(new Intl.Collator(undefined,{numeric:true,sensitivity:'base'}).compare)
    await order.selectOption('ascending')
    assert.deepEqual(await names(),sorted)
    await order.selectOption('descending')
    assert.deepEqual(await names(),sorted.reverse())
    await order.selectOption('')
    assert.deepEqual(await names(),original)
    const status=page.getByLabel('Filter by status')
    await status.selectOption('active')
    await page.waitForURL(/status=active/)
    const search=page.getByLabel('Search users')
    await search.fill('missing@example.test')
    await page.getByText('No users match these filters').waitFor()
    assert.ok(!page.url().includes('missing'))
    await page.getByRole('button',{name:/Remove Search/}).click()
    assert.equal(await status.inputValue(),'active')
    assert.equal(await search.inputValue(),'')
    await search.fill('missing@example.test')
    await page.getByRole('button',{name:/Remove Status/}).click()
    assert.equal(await search.inputValue(),'missing@example.test')
    assert.equal(await status.inputValue(),'')
    await status.selectOption('active')
    await page.waitForURL(/status=active/)
    await page.reload()
    assert.equal(await status.inputValue(),'active')
    assert.equal(await search.inputValue(),'')
    await status.selectOption('invited')
    await page.waitForURL(/status=invited/)
    await page.goBack()
    await page.waitForFunction(()=>document.querySelector('[aria-label="Filter by status"]')?.value==='active')
    await page.getByRole('button',{name:'Clear filters'}).click()
    await page.waitForURL(base+'/users'+query)
    assert.ok(await search.evaluate(el=>el===document.activeElement))
    await page.goto(base+'/users'+query+(query?'&':'?')+'status=constructor')
    assert.equal(await status.inputValue(),'')
    await visible('tbody tr')
    assert.deepEqual(errors,[])
    results.push({slug,query,reload:true,back:true,invalidIgnored:true,privateSearch:true,individualFilters:true,sortRestored:true})
  }
  await writeFile(dir+'filter-state.json',JSON.stringify(results,null,2))
  console.log(results)
}finally{
  await browser?.close()
  server.httpServer.close()
}

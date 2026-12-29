import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium } from 'playwright';

// Run against the mock build produced by ui:screenshots.
const server = await preview({ preview: {
  host: 'localhost', port: 3201, strictPort: true, allowedHosts: ['.localhost', 'localhost'],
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
    const base='http://'+slug+'.localhost:3201'
    await page.goto(base+'/dashboard')
    await visible('#login-email')
    await signIn('admin@'+slug+'.tenantos.local')


    await page.goto(base+'/settings')
    await page.setViewportSize({width:slug==='acme'?1280:320,height:900})
    const name=page.locator('#brand-name'), color=page.getByLabel('Primary color hex')
    const submit=page.getByRole('button',{name:'Save branding'})
    await name.fill(' ')
    await color.fill('not a color')
    await page.locator('#brand-logo').fill('http://example.invalid/logo.svg')
    await submit.press('Enter')
    await page.getByText('Review 3 highlighted fields before saving.').waitFor()
    assert.ok(await name.evaluate(el=>el===document.activeElement))
    assert.equal(await page.locator('[aria-invalid=true][aria-describedby]').count(),3)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.screenshot({path:dir+slug+'-branding-errors.png'})
    await name.fill('Sample workspace')
    await submit.press('Enter')
    assert.ok(await color.evaluate(el=>el===document.activeElement))
    assert.equal(await page.locator('[aria-invalid=true]').count(),2)
    await page.getByRole('button',{name:'Reset draft'}).click()
    assert.equal(await page.locator('[aria-invalid=true]').count(),0)
    await name.fill('New workspace')
    await submit.press('Enter')
    await page.getByText(/Branding saved at/).waitFor()
    assert.ok(await page.getByText(/Branding saved at/).evaluate(el=>el.parentElement===document.activeElement))
    assert.deepEqual(errors,[])
    results.push({slug,errors:3,correction:true,reset:true,successFocused:true})
  }
  await writeFile(dir+'branding.json',JSON.stringify(results,null,2))
  console.log(results)
}finally{await browser?.close();await server.httpServer.close()}

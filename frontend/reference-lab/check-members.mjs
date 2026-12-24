import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium } from 'playwright';

// Run against the mock build produced by ui:screenshots.
const server = await preview({ preview: {
  host: 'localhost', port: 3196, strictPort: true, allowedHosts: ['.localhost', 'localhost'],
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
    const base='http://'+slug+'.localhost:3196'
    await page.goto(base+'/dashboard')
    await visible('#login-email')
    await signIn('admin@'+slug+'.tenantos.local')

    await page.goto(base+'/users')
    const compact=slug==='globex'
    await page.setViewportSize({width:compact?320:1280,height:850})
    await page.emulateMedia({reducedMotion:compact?'reduce':'no-preference'})
    if(compact)await page.getByRole('button',{name:/Switch to .* theme/}).click()
    const button=name=>page.getByRole('button',{name,exact:true})
    const suspend=button('Suspend').first()
    await suspend.waitFor()
    const row=suspend.locator('xpath=ancestor::tr')
    const email=await row.locator('.user-cell__email').innerText()
    const target=page.locator('tbody tr').filter({hasText:email})
    const dialog=page.getByRole('dialog')
    for(const [trigger,title] of [[suspend,'Suspend access?'],[button('Remove '+email),'Remove member?']]){
      await trigger.press('Enter')
      await page.getByRole('dialog',{name:title}).waitFor()
      assert.ok(await button('Cancel').evaluate(b=>b===document.activeElement))
      assert.ok((await dialog.innerText()).includes(email))
      assert.ok((await dialog.innerText()).includes(slug))
      assert.equal(await dialog.evaluate(d=>d.scrollWidth>d.clientWidth),false)
      if(compact)assert.equal(await dialog.evaluate(d=>getComputedStyle(d).animationName),'none')
      await page.screenshot({path:dir+slug+'-'+title.split(' ')[0]+'.png'})
      await page.keyboard.press('Escape')
      await dialog.waitFor({state:'hidden'})
      assert.ok(await trigger.evaluate(b=>b===document.activeElement))
    }
    await suspend.press('Enter')
    await button('Suspend access').press('Enter')
    await target.getByRole('button',{name:'Activate'}).waitFor()
    await target.getByRole('button',{name:'Activate'}).click()
    await target.getByRole('button',{name:'Suspend'}).waitFor()
    await button('Remove '+email).click()
    await button('Remove member').click()
    await page.getByText('Membership removed.').waitFor()
    await target.waitFor({state:'detached'})
    await page.locator('tbody tr').first().waitFor()
    assert.equal(await target.count(),0)
    assert.deepEqual(errors,[])
    results.push({slug,compact,email,escapeRestored:true,suspended:true,reactivated:true,removed:true})
  }
  await writeFile(dir+'membership.json',JSON.stringify(results,null,2))
  console.log(results)
}finally{
  await browser?.close()
  server.httpServer.close()
}

import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium } from 'playwright';

// Run against the mock build produced by ui:screenshots.
const server = await preview({ preview: {
  host: 'localhost', port: 3204, strictPort: true, allowedHosts: ['.localhost', 'localhost'],
} });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({hasTouch:true});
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
    await page.setViewportSize({width:1440,height:820})
    const base='http://'+slug+'.localhost:3204'
    await page.goto(base+'/dashboard')
    await visible('#login-email')
    await signIn('admin@'+slug+'.tenantos.local')


    const trigger=page.getByRole('button',{name:/Account menu for/})
    const action=page.getByRole('menuitem',{name:'Sign out'})
    const focused=el=>el.evaluate(e=>document.activeElement===e)
    assert.equal(await page.locator('meta[name=robots]').getAttribute('content'),'noindex, nofollow')
    for(const [route,label] of [['dashboard','Dashboard'],['users','Users'],['roles','Roles & permissions'],['settings','Branding & features'],['billing','Billing & usage']]){
      const link=page.locator('#app-sidebar .app-sidebar__link[href="/'+route+'"]')
      await link.click()
      await page.waitForFunction(label=>document.title.startsWith(label+' · '),label)
      assert.ok((await page.title()).toLowerCase().includes(slug))
    }
    for(const width of [1440,320]){
      await page.setViewportSize({width,height:820})
      await trigger.press('ArrowDown')
      await action.waitFor()
      assert.ok(await focused(action))
      await page.keyboard.press('End')
      assert.ok(await focused(action))
      await page.screenshot({path:dir+slug+'-account-'+width+'.png'})
      await page.keyboard.press('Escape')
      assert.ok(await focused(trigger))
      await trigger.press('Enter')
      await action.waitFor()
      await page.keyboard.press('Shift+Tab')
      assert.ok(await focused(trigger))
      await trigger.tap()
      await action.waitFor()
      await page.touchscreen.tap(width/2, 550)
      await action.waitFor({state:'hidden'})
      assert.equal(await trigger.getAttribute('aria-expanded'),'false')
      results.push({slug,width,keyboard:true,tap:true,titles:true})
    }
    assert.deepEqual(errors,[])
  }
  await writeFile(dir+'account-menu.json',JSON.stringify(results,null,2))
  console.log(results)
}finally{await browser?.close();await server.httpServer.close()}

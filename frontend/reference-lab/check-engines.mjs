import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium, firefox, webkit } from 'playwright';

// Run against the mock build produced by ui:screenshots.
const server = await preview({ preview: {
  host: 'localhost', port: 3207, strictPort: true, allowedHosts: ['.localhost', 'localhost'],
} });
let browser;
try {

 const dir='../docs/TenantOS-Kit/evidence/application/'
 await mkdir(dir,{recursive:true})
 const records=[]
 for(const engine of [chromium,firefox,webkit]){
  browser=await engine.launch()
  const page=await browser.newPage({reducedMotion:'reduce'})
  page.setDefaultTimeout(9000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.name))
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text().slice(0,80))})
  const base='http://localhost:3207'
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    return url.origin===base&&!url.pathname.startsWith('/api/')?route.continue():route.abort()
  })
  for(const slug of ['acme','globex']){
    await page.setViewportSize({width:1280,height:860})
    await page.goto(base+'/users?tenant='+slug)
    await page.fill('#login-email','admin@'+slug+'.tenantos.local')
    await page.fill('#login-password','demo-password')
    await page.click('button[type=submit]')
    await page.locator('tbody tr').first().waitFor()
    const layouts=[]
    for(const theme of ['light','dark']){
      const toggle=page.getByRole('button',{name:/Switch to .* theme/})
      if(await page.getByRole('button',{name:'Switch to '+theme+' theme'}).count())await toggle.click()
      for(const route of ['dashboard','billing','settings','roles','users']){
        await page.goto(base+'/'+route+'?tenant='+slug)
        await page.locator('main .page').first().waitFor()
        await page.waitForFunction(()=>!document.querySelector('.skeleton,.state__spinner'))
        assert.equal(await page.locator('html').getAttribute('data-theme'),theme)
        for(const width of [320,375,390,768,1024,1280,1440,1920]){
          await page.setViewportSize({width,height:860})
          await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
          const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
          assert.ok(overflow<=0, [engine.name(),slug,route,width,overflow].join(' '))
          layouts.push({theme,route,width,overflow})
        }
      }
    }
    const suspend=page.getByRole('button',{name:'Suspend',exact:true}).first()
    await suspend.press('Enter')
    const cancel=page.getByRole('button',{name:'Cancel',exact:true})
    await cancel.waitFor()
    assert.ok(await cancel.evaluate(el=>document.activeElement===el))
    await page.keyboard.press('Escape')
    await cancel.waitFor({state:'hidden'})
    assert.ok(await suspend.evaluate(el=>document.activeElement===el))
    await page.context().setOffline(true)
    await page.getByText(/Offline. This demo/).waitFor()
    await page.context().setOffline(false)
    await page.getByText(/Offline. This demo/).waitFor({state:'hidden'})
    await page.locator('#app-sidebar .app-sidebar__link[href^="/settings"]').click()
    await page.fill('#brand-name','工房 · مركز أبحاث · Forschungsarbeitsgemeinschaft')
    await page.setViewportSize({width:390,height:830})
    await page.getByText('Unsaved changes', { exact: true }).waitFor()
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.screenshot({path:dir+engine.name()+'-'+slug+'-scripts.png',fullPage:true})
    await page.setViewportSize({width:1280,height:860})
    await page.locator('#app-sidebar [aria-label="Sign out"]').click()
    await page.locator('#login-email').waitFor()
    assert.deepEqual(errors,[])
    records.push({slug,engine:engine.name(),version:browser.version(),layouts,focus:true,reconnected:true,logout:true})
    console.log(engine.name(),slug,'PASS')
    await writeFile(dir+'engines.json',JSON.stringify(records,null,2))
  }
  await browser.close()
 }
}finally{await browser?.close();await server.httpServer.close()}

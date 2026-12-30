import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium } from 'playwright';

// Run against the mock build produced by ui:screenshots.
const server = await preview({ preview: {
  host: 'localhost', port: 3202, strictPort: true, allowedHosts: ['.localhost', 'localhost'],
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
    const base='http://'+slug+'.localhost:3202'
    await page.goto(base+'/dashboard')
    await visible('#login-email')
    await signIn('admin@'+slug+'.tenantos.local')


    await page.goto(base+'/billing')
    const compact=slug==='globex'
    await page.setViewportSize({width:compact?320:1280,height:900})
    await page.emulateMedia({reducedMotion:compact?'reduce':'no-preference'})
    if(compact)await page.getByRole('button',{name:/Switch to .* theme/}).click()
    const summary=page.locator('.usage-data summary')
    await summary.press('Enter')
    const table=page.getByRole('table',{name:'Daily API requests',exact:true})
    await table.waitFor()
    const values=await table.locator('tbody tr').evaluateAll(rows=>rows.map(row=>row.cells[0].textContent+': '+row.cells[1].textContent+' requests'))
    assert.ok(values.length)
    assert.deepEqual(values,await page.locator('.usage-bars__col').evaluateAll(cols=>cols.map(c=>c.title)))
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    const meter=page.locator('[role=progressbar]').first()
    await meter.evaluate(async el=>{
      const fill=el.firstElementChild
      if(!fill)return
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      if(typeof fill.getAnimations==='function'){
        const animations=fill.getAnimations().filter(a=>a.playState!=='finished')
        await Promise.all(animations.map(a=>a.finished.catch(()=>{})))
      }
      await new Promise(resolve=>requestAnimationFrame(resolve))
    })
    const reading=await meter.evaluate(el=>{
      const fill=el.firstElementChild
      const style=getComputedStyle(fill)
      const trackWidth=el.getBoundingClientRect().width
      const fillWidth=fill.getBoundingClientRect().width
      const runningAnimations=typeof fill.getAnimations==='function'
        ? fill.getAnimations().filter(a=>a.playState==='running').length
        : 0
      return {
        value:Number(el.getAttribute('aria-valuenow')),
        width:Math.round(100*fillWidth/trackWidth),
        trackWidth:Math.round(trackWidth*100)/100,
        fillWidth:Math.round(fillWidth*100)/100,
        motion:style.transitionDuration,
        animationName:style.animationName,
        animationDuration:style.animationDuration,
        runningAnimations,
      }
    })
    // Account for up to 1 pixel of rounding when converting rendered widths to integer percent.
    const roundingTolerance=reading.trackWidth>0?Math.ceil(100/reading.trackWidth):0
    assert.ok(
      Math.abs(reading.value-reading.width)<=roundingTolerance,
      `Expected ${slug} meter width ${reading.width}% to match aria-valuenow ${reading.value}% within ${roundingTolerance}%`
    )
    if(compact){
      assert.equal(reading.motion,'0s')
      assert.equal(reading.animationName,'none')
      assert.equal(reading.runningAnimations,0)
    }else{
      assert.equal(reading.motion,'0.64s')
      assert.equal(reading.animationName,'meter-grow')
      assert.equal(reading.animationDuration,'0.76s')
    }
    await page.locator('.daily-chart').screenshot({path:dir+slug+'-daily.png'})
    await summary.press('Space')
    await table.waitFor({state:'hidden'})
    assert.deepEqual(errors,[])
    results.push({slug,rows:values.length,...reading})
  }
  await writeFile(dir+'billing.json',JSON.stringify(results,null,2))
  console.log(results)
}finally{await browser?.close();await server.httpServer.close()}

import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium } from 'playwright';

// Run against the mock build produced by ui:screenshots.
const server = await preview({ preview: {
  host: 'localhost', port: 3205, strictPort: true, allowedHosts: ['.localhost', 'localhost'],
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
  const cdp=await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:3})
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:40,downloadThroughput:1200000,uploadThroughput:500000})
  await page.addInitScript(()=>{
    window.sample={lcpMs:null,layoutShiftSum:0,maxEventMs:null}
    const watch=(type,record)=>new PerformanceObserver(list=>list.getEntries().forEach(record)).observe({type,buffered:true,durationThreshold:16})
    watch('largest-contentful-paint',entry=>window.sample.lcpMs=entry.startTime)
    watch('layout-shift',entry=>{if(!entry.hadRecentInput)window.sample.layoutShiftSum+=entry.value})
    watch('event',entry=>{if(entry.interactionId)window.sample.maxEventMs=Math.max(window.sample.maxEventMs||0,entry.duration)})
  })
  for(const slug of ['acme','globex']){
    const base='http://'+slug+'.localhost:3205'
    await page.goto(base+'/dashboard')
    await visible('#login-email')
    await signIn('admin@'+slug+'.tenantos.local')


    await page.goto(base+'/dashboard')
    await visible('.chart')
    await page.waitForTimeout(400)
    const start=performance.now()
    await page.locator('#app-sidebar .app-sidebar__link[href="/users"]').click()
    await visible('tbody tr')
    const routeMs=performance.now()-start
    await page.getByLabel('Search users').fill('missing')
    await page.getByText('No users match these filters').waitFor()
    await page.getByRole('button',{name:'Clear filters'}).click()
    await visible('tbody tr')
    await page.waitForTimeout(400)
    const sample=await page.evaluate(()=>window.sample)
    assert.ok(sample.lcpMs>0)
    results.push({slug,routeMs,...sample})
  }
  assert.deepEqual(errors,[])
  const phase=process.argv.includes('--baseline')?'before':'after'
  await writeFile(dir+'vitals-'+phase+'.json',JSON.stringify(results,null,2))
  console.log(results)
}finally{await browser?.close();await server.httpServer.close()}

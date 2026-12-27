import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium } from 'playwright';

// Run against the mock build produced by ui:screenshots.
const server = await preview({ preview: {
  host: 'localhost', port: 3197, strictPort: true, allowedHosts: ['.localhost', 'localhost'],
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
    const base='http://'+slug+'.localhost:3197'
    await page.goto(base+'/dashboard')
    await visible('#login-email')
    await signIn('admin@'+slug+'.tenantos.local')


    const primary=slug==='acme'?'#ffffff':'#000000'
    await page.goto(base+'/settings')
    await page.getByLabel('Primary color hex').fill(primary)
    await page.getByRole('button',{name:'Save branding'}).click()
    await page.getByText(/Branding saved at/).waitFor()
    for(const route of ['settings','roles']){
      await page.goto(base+'/'+route)
      if(route==='roles'){
        await page.locator('.role-list__item').filter({hasText:'Billing Manager'}).click()
        await page.locator('.permission-group input').first().check()
      }
      const control=page.locator(route==='roles'?'.permission-group input:checked':'.switch input:checked + .switch__track').first()
      await control.waitFor()
      for(let i=0;i<2;i++){
        await page.waitForTimeout(300)
        const data=await control.evaluate((el,route)=>{
          const lum=str=>str.match(/\d+/g).slice(0,3).reduce((sum,x,i)=>{
            const n=x/255
            return sum+[.2126,.7152,.0722][i]*(n<=.04045?n/12.92:((n+.055)/1.055)**2.4)
          },.05)
          const root=document.documentElement
          const fill=getComputedStyle(el).backgroundColor
          const mark=getComputedStyle(el,route==='roles'?'::before':'::after').backgroundColor
          const ratio=lum(fill)/lum(mark)
          return {theme:root.dataset.theme,brand:root.style.getPropertyValue('--tenant-primary'),fill,mark,contrast:Math.max(ratio,1/ratio)}
        },route)
        assert.equal(data.brand.toLowerCase(),primary)
        assert.ok(data.contrast>=3,JSON.stringify(data))
        results.push({slug,route,...data})
        await control.locator('..').screenshot({path:dir+slug+'-'+route+'-control-'+i+'.png'})
        await page.getByRole('button',{name:/Switch to .* theme/}).click()
      }
    }
  }
  assert.deepEqual(errors,[])
  await writeFile(dir+'palette.json',JSON.stringify(results,null,2))
  console.log('Minimum contrast',Math.min(...results.map(t=>t.contrast)))
}finally{
  await browser?.close()
  server.httpServer.close()
}

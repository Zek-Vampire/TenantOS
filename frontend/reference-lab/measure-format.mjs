import { formatNumber, formatDate, formatCurrency } from '../src/utils/format.js'
import { writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const samples=[]
const start=performance.now()
for(let run=0;run<7;run++){
 const before=performance.now()
 for(let i=0;i<500;i++){
   assert.equal(formatDate('2026-12-01'), 'Dec 1, 2026')
   assert.equal(formatNumber(12345), '12,345')
   assert.equal(formatCurrency(2650,'USD'),'$26.50')
 }
 samples.push(performance.now()-before)
}
const report={runtime:process.version,samples,medianMs:[...samples].sort((a,b)=>a-b)[3],elapsed:performance.now()-start}
console.log(report)
const phase=process.argv.includes('--baseline')?'before':'after'
await writeFile(new URL('../../docs/TenantOS-Kit/evidence/format-'+phase+'.json',import.meta.url),JSON.stringify(report,null,2))

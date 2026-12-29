import {readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import assert from 'node:assert/strict'

const assets=readdirSync('dist/assets').map(file=>{
 const source=readFileSync('dist/assets/'+file)
 assert.doesNotMatch(file,/\.(wasm|webm|glb)$/)
 assert.doesNotMatch(source.toString(),/GPUComputationRenderer|THREE\.WebGLRenderer|rapier3d|reference-lab|TenantOS \/ Studio|R21-011/i,file)
 return {file,bytes:source.length,gzip:gzipSync(source).length}
})
assert.ok(assets.some(a=>/^index-.*\.js$/.test(a.file)))
const bytes=assets.reduce((sum,a)=>sum+a.bytes,0)
writeFileSync('../docs/TenantOS-Kit/evidence/application/production.json',JSON.stringify({bytes,assets},null,2)+'\n')
console.log(bytes,assets.filter(a=>a.file.startsWith('index-')))

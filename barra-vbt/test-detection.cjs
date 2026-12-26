// node test-detection.cjs — compare the shipped WASM with the JS fallback, without a DOM.
const assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm')
const read=name=>fs.readFileSync(__dirname+'/'+name,'utf8')
const src=read('app.js')
const fallback=vm.runInNewContext(src.slice(src.indexOf('function detect('),src.indexOf('function calculate('))+';({detect,measure})')
const worker=vm.createContext({})
worker.importScripts=name=>vm.runInContext(read(name),worker,{filename:name})
assert.ok(fs.existsSync(__dirname+'/detection.js'),'worker adapter not built')
worker.importScripts('detection.js')
const api=worker.BARRA_DETECTION
const moduleBytes=fs.readFileSync(__dirname+'/detection.wasm')
const wasm=new WebAssembly.Module(moduleBytes)
assert.deepEqual(WebAssembly.Module.imports(wasm),[])
const e=new WebAssembly.Instance(wasm).exports
e.__wasm_call_ctors?.()
let cases=0
function compare(p,...options){
 const expected=structuredClone(fallback.detect(p,...options))
 const actual=structuredClone(api.detect(e,p,...options))
 assert.deepEqual(actual,expected,`detection case ${++cases}: ${options}`)
 return actual
}
function trace(segments,loss=-1){
 const p=[{t:0,y:0}]
 for(const [n,h] of segments){
  const y=p.at(-1).y
  for(let i=1;i<=n;i++)p.push({t:p.length/30,y:y+(-h-y)*i/n,lost:p.length===loss})
 }
 return p
}
compare([],.01,.08)
compare([{t:0,y:0}],.01,.14)
const squat=trace([[15,0],[30,-50],[30,0],[7,-1],[7,1],[30,-48],[25,0]],53)
squat[53].lossTime=1.125
for(const rear of [false,true]){
 const reps=compare(squat,.01,.14,rear)
 assert.equal(reps.length,2)
 assert.equal(reps[0].reason,'Pérdida de seguimiento · 1.13 s')
 assert.ok(!reps[1].reason)
 assert.equal(compare(trace([[30,40]]),.01,.14,rear).length,rear?0:1)
}
assert.deepEqual(structuredClone(api.measure(e,squat,.01,42,71)),structuredClone(fallback.measure(squat,.01,42,71)))
const setup=[[15,0],[12,10],[15,10],[30,-20],[30,-20]]
for(const tail of [
 [[18,10],[30,10]],[[18,7],[3,7],[6,10],[20,10]],[[18,8],[12,8],[30,-20],[18,10],[12,10]],
 [[18,10],[30,-20],[18,10],[20,10]],[[18,9.6],[20,9.6]],[[18,9.4],[20,9.4]],
 [[9,-6],[9,-11],[12,10],[30,10]],[[9,-14]]
])compare(trace([...setup,...tail],108),.01,.08)
compare(trace([[18,30],[30,30]],0),.01,.08,false,true)
const pull=[[60,0],[30,50],[15,50],[12,0]]
for(const path of [pull,[...pull,[2,2],[2,1],[300,1],[30,50],[12,50]],
 [[24,35],[6,28],[24,50],[15,50]],[[30,50],[7,50]],[[30,50],[8,50]],
 [[60,0],[15,25],[45,25],[15,50],[15,50],[12,0]]
])compare(trace(path,31),.01,.14,false,false,true)

// Vary time offsets, scale, reversals, holds, tracking loss and clipping.
let seed=173
function rand(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n}
for(let j=0;j<128;j++){
 let h=0
 const p=trace(Array.from({length:10},()=>[1+rand(40),rand(4)?h=rand(110)-55:h]),rand(145))
 const s=[.0025,.00423,.01][j%3]
 for(const point of p){point.t+=j/7;point.y=170+point.y*.01/s}
 for(const options of [[.14],[.14,true],[.08],[.14,false,false,true]])compare(p,s,...options)
}
console.log(`Detection: ${cases} exact JS/WASM matches and manual measurement OK`)

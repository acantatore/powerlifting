const fs=require('node:fs'),assert=require('node:assert/strict')
const snapshot=require('./snapshot.js').BARRA_SNAPSHOT_MODULE.buildSnapshot
const src=fs.readFileSync(__dirname+'/vbt.js','utf8')
const metrics=new Function(src.slice(src.indexOf('function metrics('),src.indexOf('function model('))+';return metrics')()
require('./sticking.js')
require('./analytics.js')
const wasm=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(__dirname+'/analytics.wasm'))).exports
wasm.__wasm_call_ctors?.()
const api=BARRA_ANALYTICS.bind(wasm)
function compare(fn,params){
  globalThis.BARRA_STATS=null
  const js=fn(...params)
  globalThis.BARRA_STATS=api
  assert.deepEqual(fn(...params),js)
  return js
}
for(let i=0;i<128;i++){
  const rs=Array.from({length:i%29},(_,j)=>({mean:(1+(i*37+j*73)%91)/100,peak:0.9+j/29,dist:.38,t:j,duration:1}))
  const c={kg:i%3?95:null,rm:i%5?143:null,goal:i%2?.5:null,limit:i%7?20:null}
  assert.equal(api.metrics(rs,c).n,rs.length)
  compare(snapshot,[rs,c,{}]);compare(metrics,[rs,c])
}
let hits=0
for(let n=17;n<=90;n++){
  let y=440
  const ps=Array.from({length:n},(_,i)=>({t:i/30,y:y-=Math.abs(i-n/2)<6?.9:5}))
  const result=compare(BARRA_STICKING.detect,[ps,.003,{a:0,b:n-1}])
  if(result){hits++;assert.equal(ps.includes(result.point),true)}
  ps[4].lost=true
  assert.equal(compare(BARRA_STICKING.detect,[ps,.003,{a:0,b:n-1}]),null)
}
assert(hits>0)
console.log('OK: 128 series, 148 speed profiles, sticking points:',hits)
const model=new Function(src.slice(src.indexOf('function model('),src.indexOf('const num='))+';return model')()
for(let n=3;n<50;n++){
 const data=Array.from({length:n},(_,i)=>({kg:60+i*3,best:.90-i*.015}))
 const fit=compare(model,[data,.15])
 assert.deepEqual(api.model(data.map(({kg,best})=>[kg,best]),.15),fit)
 data.reverse().forEach((entry,i)=>{entry.best=.90-i*.015})
 assert.deepEqual(compare(model,[data,null]),{n,invalid:true})
}
console.log('Load/velocity regression and 1RM limits OK')

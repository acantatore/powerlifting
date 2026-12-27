// Time grid, lifetime, cancellation and failover, independent of browser codecs.
const assert = require('node:assert/strict')
require('./sampling.js')
const {sample} = globalThis.BARRA_SAMPLING
async function exercise({times,fail=false,stopAfter,throws=false}) {
  let live=0, cancelled=false
  const seen=[]
  const decode=async (blob,from,to,emit,stop)=>{
    for(const t of times){
      if(stop())break
      await emit({clone(){
        live++
        return {t,duration:40000,close(){ live--;this.closed=true }}
      }},t)
    }
    if(fail)throw Error('decoder')
  }
  try{
    const engine=await sample({blob:{},start:1,index:1,end:1.2,decode,stop:()=>cancelled,
      async take(f,t){
        assert(!f?.closed)
        if(throws)throw Error('lost')
        seen.push([f?.t,t]);cancelled=seen.length===stopAfter
      }})
    assert.deepEqual(seen.map(p=>p[1]),Array.from(seen,(_,i)=>1+(i+1)/30))
    return [engine,seen.map(p=>p[0])]
  }finally{assert.equal(live,0)}
}
;(async()=>{
  const times=[1,1.04,1.066667,1.08,1.15,1.20]
  assert.deepEqual(await exercise({times}),['webcodecs',[1,1.066667,1.08,1.08,1.15,1.20]])
  assert.deepEqual(await exercise({times:[],fail:true}),['video',Array(6).fill(undefined)])
  assert.deepEqual(await exercise({times:[1,1.05],fail:true}),['mixed',[1,...Array(5).fill(undefined)]])
  assert.deepEqual(await exercise({times,stopAfter:2}),['webcodecs',[1,1.066667]])
  await assert.rejects(exercise({times,throws:true}),/lost/)
  console.log('OK: VFR, PTS rounding, fallback, cancellation, frame lifetime, tracker errors')
})()

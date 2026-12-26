// Playwright: real PWA under a path prefix, no network during analysis.
const {chromium}=require('playwright')
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const mime={'.js':'text/javascript','.wasm':'application/wasm','.css':'text/css','.html':'text/html','.mp4':'video/mp4','.webmanifest':'application/manifest+json'}
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost').pathname
 const file=path.resolve(__dirname,url.slice(5)||'index.html')
 if(!url.startsWith('/vbt/')||!file.startsWith(__dirname+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return res.writeHead(404).end()
 res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'})
 fs.createReadStream(file).pipe(res)
})
async function main(){
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH})
 try{
  const context=await browser.newContext(),page=await context.newPage(),errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  await page.goto('http://127.0.0.1:'+server.address().port+'/vbt/')
  await page.waitForFunction(()=>navigator.serviceWorker.controller,null,{timeout:15000})
  await page.waitForSelector('#pwa-status.ok',{state:'attached',timeout:15000})
  assert(await page.evaluate(async()=>{
   const reg=await navigator.serviceWorker.ready
   const manifest=await fetch(document.querySelector('link[rel=manifest]').href)
   return reg.scope===new URL('./',location.href).href && (await manifest.json()).display==='standalone'
  }))
  await context.setOffline(true)
  await page.reload()
  assert(await page.evaluate(()=>fetch('./not-in-shell').then(()=>false,()=>true)))
  const movements=['Sentadilla','Banca','Peso muerto']
  async function analyze(movement,legacy=false,jsOnly=false){
   await page.evaluate(({movement,legacy,jsOnly})=>{
    if(legacy)window.VideoDecoder=undefined
    if(jsOnly){window.Worker=undefined;window.WebAssembly=undefined}
    selectLift(movement);window.BARRA_LAST_RUN=null;document.getElementById('demo').click()
   },{movement,legacy,jsOnly})
   await page.waitForFunction(()=>window.BARRA_LAST_RUN && !busy,null,{timeout:60000})
   const result=await page.evaluate(()=>({stats:BARRA_LAST_RUN,warning,
    reps:reps.map(r=>[r.a,r.b,r.mean,r.peak]),path:points.map(p=>[p.t,p.x,p.y])}))
   const {stats,warning,reps,path}=result
   console.log(movement,JSON.stringify({...stats,profiles:undefined,warning,reps,count:path.length}))
   assert.equal(stats.decoder,legacy?'video':'webcodecs')
   assert.equal(stats.tracker,!jsOnly?'blood-worker':'js')
   assert.equal(stats.detection,!jsOnly?'blood':undefined)
   assert.equal(reps.length,2);assert.equal(warning,'')
   assert.equal(stats.samples,path.length-1)
   assert(legacy?stats.seekMs>0:stats.decodeWaitMs>0)
   return {reps,path}
  }
  const results=[]
  for(const movement of movements)results.push(await analyze(movement))
  // Preview rewinds without leaving a point, then a real run can be stopped.
  const preview=await page.evaluate(async()=>{
   await seek(0);resetMarks();marks=[[320,270],[320,450]]
   await run(true)
   return [v.currentTime,points.length,BARRA_LAST_RUN.samples,warning,busy]
  })
  assert.deepEqual(preview,[0,0,30,'',false])
  for(const mode of ['immediate','seek','rejected','offset']){
   const state=await page.evaluate(async mode=>{
    const sample=BARRA_SAMPLING.sample,originalSeek=seek
    const stop=()=>document.getElementById('stop').click()
    if(mode==='offset')await seek(.01)
    else BARRA_SAMPLING.sample=opts=>{
     if(mode==='immediate')stop()
     else seek=async t=>{await originalSeek(t);stop();if(mode==='rejected')throw Error('late seek error')}
     return sample({...opts,decode:null})
    }
    try{await run(mode==='offset')}finally{seek=originalSeek;BARRA_SAMPLING.sample=sample}
    const state=[points.length,$('run').disabled,$('preview').disabled,recovery,BARRA_LAST_RUN.samples,BARRA_LAST_RUN.seekMs>0,warning.includes('detenido')]
    if(mode==='offset')await seek(0)
    return state
   },mode)
   assert.deepEqual(state,[0,false,false,null,mode==='offset'?30:0,mode==='seek',mode!=='offset'],mode)
  }
  const stopped=await page.evaluate(async()=>{
   const sample=BARRA_SAMPLING.sample
   BARRA_SAMPLING.sample=opts=>sample({...opts,take:async(...args)=>{
    await opts.take(...args)
    if(points.length===6)document.getElementById('stop').click()
   }})
   try{await run()}finally{BARRA_SAMPLING.sample=sample}
   return [points.length,!!warning,busy,Math.abs(points.at(-1).t-v.currentTime)<.001]
  })
  assert.deepEqual(stopped,[6,true,false,true])
  // Inject a tracking loss, not a decoding fault. Resume at the missing sample.
  const resumed=await page.evaluate(async()=>{
   await seek(0);resetMarks();marks=[[320,270],[320,450]];trimEnd=1
   const sample=BARRA_SAMPLING.sample
   BARRA_SAMPLING.sample=opts=>sample({...opts,take:async(...args)=>{
    if(points.length===6)throw Error('test loss')
    await opts.take(...args)
   }})
   try{await run()}finally{BARRA_SAMPLING.sample=sample}
   if(!warning.includes('test loss')||recovery!==6/30)throw Error('lost sample not recoverable')
   await document.getElementById('resume').onclick()
   if(!remark)throw Error('resume mark not enabled')
   const {x,y}=points.at(-1)
   await run(false,[x,y])
   return [points.length,points.every((p,i)=>p.t===i/30),points[6].lost,warning,BARRA_LAST_RUN.decoder]
  })
  assert.deepEqual(resumed,[31,true,true,'','webcodecs'])
  assert.deepEqual(await page.evaluate(async()=>{
   await seek(0);resetMarks();marks=[[320,270],[320,450]];trimEnd=1
   const Original=window.Worker
   window.Worker=class extends Original{
    postMessage(data,transfer){
     if(!data.init&&points.length===6){this.onerror(new Event('error'));return}
     super.postMessage(data,transfer)
    }
   }
   try{await run()}finally{window.Worker=Original}
   if(recovery!==6/30)throw Error('worker failure not recoverable')
   await $('resume').onclick()
   const {x,y}=points.at(-1)
   await run(false,[x,y])
   return [points.length,BARRA_LAST_RUN.tracker,warning]
  }),[31,'js',''])
  await page.reload()
  assert.deepEqual(await page.evaluate(async()=>{
   const original=window.fetch
   let signal
   window.fetch=(url,...args)=>{
    if(!String(url).includes('.wasm'))return original(url,...args)
    signal=args[0]?.signal
    return new Promise(()=>{})
   }
   try{
    const step=await Promise.race([BARRA_CORE.start(new Uint8ClampedArray(100*100*4).map((_,i)=>i%131),[50,50,10,100,100,false,10,true],{}),new Promise((_,reject)=>setTimeout(()=>reject(Error('WASM startup hung')),12500))])
    step?.close()
    return [!!step,!!window.BARRA_STATS,signal?.aborted]
   }finally{window.fetch=original}
  }),[false,false,true])
  // A fresh document clears previously loaded WASM modules before disabling them.
  await page.reload()
  for(const [i,movement] of movements.entries()){
   assert.deepEqual(await analyze(movement,false,true),results[i])
  }
  const legacy=await analyze(movements[0],true,true)
  // HTMLVideoElement seeks may choose an adjacent frame. Keep this check
  // separate from exact tracking parity on the same WebCodecs frames.
  assert.equal(legacy.path.length,results[0].path.length)
  legacy.reps.forEach(([start,end,mean,peak],i)=>{
   const [a,b,v,p]=results[0].reps[i]
   assert(Math.abs(start-a)<=1 && Math.abs(end-b)<=1)
   assert(Math.abs(mean-v)<.02 && Math.abs(peak-p)<.08)
  })
  assert.deepEqual(errors,[])
 }finally{await browser.close()}
}
server.listen(0,'127.0.0.1',()=>main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close()))

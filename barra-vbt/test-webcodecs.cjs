// node test-webcodecs.cjs — Playwright + a browser with H.264 WebCodecs.
const assert=require('node:assert/strict')
const path=require('node:path')
const {chromium}=require('playwright')

async function test(){
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || (process.platform==='win32'?'msedge':'chromium')})
 try{
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('http://localhost/**',r=>r.fulfill({contentType:'text/html',body:'<input type=file>'}))
  await page.goto('http://localhost/')
  for(const file of ['vendor/mp4box.min.js','webcodecs.js']){
   await page.addScriptTag({path:path.join(__dirname,file)})
  }
  assert.equal(await page.evaluate(()=>typeof globalThis.BARRA_VIDEO?.decode),'function')
  const load=name=>page.setInputFiles('input',path.join(__dirname,name))
  for(const [name,count] of [['demo.mp4',210],['bench-demo.mp4',270],['deadlift-demo.mp4',240]]){
   await load(name)
   const result=await page.evaluate(async end=>{
    const blob=document.querySelector('input').files[0]
    const ctx=document.createElement('canvas').getContext('2d')
    const times=[]
    let last
    await BARRA_VIDEO.decode(blob,0,end,async(frame,t)=>{
     if(last?.codedWidth)throw Error('Previous frame still open')
     last=frame
     if(times.length%40===0)await new Promise(resolve=>setTimeout(resolve,5))
     if(frame.codedWidth!==640||frame.codedHeight!==480)throw Error('Bad frame')
     if(Math.abs(frame.timestamp-t*1e6)>.51)throw Error('Wrong movie timestamp')
     ctx.drawImage(frame,0,0)
     times.push(t)
    },()=>false)
    return {times,closed:last?.codedWidth===0}
   },count/30)
   assert.ok(result.closed)
   assert.equal(result.times.length,count)
   result.times.forEach((t,i)=>assert.ok(Math.abs(t-i/30)<1e-6,`${name}: ${i} at ${t}`))
   console.log(`${name}: ${count} frames, PTS and lifetimes OK`)
  }
  const result=await page.evaluate(async()=>{
   const {decode}=BARRA_VIDEO,blob=document.querySelector('input').files[0]
   let cancelled=0,frame,propagated=false,bad=false
   await decode(blob,0,5,async f=>{cancelled++;frame=f},()=>cancelled>=3)
   const closedOnStop=frame?.codedWidth===0
   const error=new Error('tracker failed')
   try{await decode(blob,0,5,async f=>{frame=f;throw error})}catch(e){propagated=e===error}
   const closedOnError=frame?.codedWidth===0
   try{await decode(blob.slice(0,255),0,1,()=>{})}catch{bad=true}
   // Relocate moov beyond a sparse 64-bit free box. Keep the compressed demo
   // at its original offsets and set a quarter-turn in its track matrix.
   const bytes=new Uint8Array(await blob.arrayBuffer())
   const locate=tag=>new TextDecoder('latin1').decode(bytes).indexOf(tag)
   const moov=locate('moov')-4,matrix=locate('tkhd')+44
   const view=new DataView(bytes.buffer)
   ;[0,65536,0,-65536,0,0,0,0,1073741824].forEach((x,i)=>view.setInt32(matrix+i*4,x))
   const tail=bytes.slice(moov,moov+view.getUint32(moov))
   const free=new Uint8Array(16),header=new DataView(free.buffer)
   header.setUint32(0,1);header.setUint32(4,0x66726565);header.setBigUint64(8,6n<<30n)
   view.setUint32(moov+4,0x66726565)
   const tailAt=bytes.length+Number(header.getBigUint64(8))
   const sparse={size:tailAt+tail.length,slice(start,end){
    if(end-start>1024*1024)throw Error('unbounded read')
    if(start===bytes.length)return new Blob([free])
    if(start>=tailAt)return new Blob([tail.slice(start-tailAt,end-tailAt)])
    return new Blob([bytes.slice(start,end)])
   }}
   const times=[]
   await decode(sparse,2.125,2.4,(f,t)=>{
    if(f.displayWidth!==480||f.displayHeight!==640)throw Error('Wrong orientation')
    times.push(t)
   })
   return {cancelled,closedOnStop,propagated,closedOnError,bad,times}
  })
  assert.deepEqual(result,{cancelled:3,closedOnStop:true,propagated:true,closedOnError:true,bad:true,
   times:Array.from({length:10},(_,i)=>(63+i)/30)})
  assert.deepEqual(errors,[])
  console.log('Stop, callback errors, malformed file, sparse reads, rotation and inclusive trim OK')
 }finally{await browser.close()}
}
test().catch(error=>{console.error(error);process.exitCode=1})

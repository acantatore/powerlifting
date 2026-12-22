// node test-bench-demo.cjs (requiere FFmpeg). Seguimiento del MP4 ya comprimido.
const assert=require('node:assert/strict')
require('./sticking.js')
const {readFileSync}=require('node:fs')
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const src=readFileSync(__dirname+'/app.js','utf8')
const canvas={width:640,height:480}
const marks=[[240,68],[240,248]]
const {center,tracker,detect}=new Function('canvas','rearView','marks',
 src.slice(src.indexOf('function center('),src.indexOf('function draw('))+
 src.slice(src.indexOf('function tracker('),src.indexOf('async function run('))+
 src.slice(src.indexOf('function detect('),src.indexOf('function calculate('))+
 ';return {center,tracker,detect}')(canvas,false,marks)

// Procesar de a un cuadro para evitar reservar 332 MB de RGBA.
async function trackFrames(stream,x,y,radius){
 const frame=Buffer.alloc(canvas.width*canvas.height*4)
 const points=[]
 let used=0,track
 for await(const chunk of stream){
  for(let k=0;k<chunk.length;){
   const n=chunk.copy(frame,used,k)
   k+=n;used+=n
   if(used<frame.length)continue
   track??=tracker(frame,x,y,radius,true)
   points.push({t:points.length/30,...track(frame)})
   used=0
  }
 }
 assert.equal(used,0)
 return points
}

async function decode(file,...disc){
 const video=spawn('ffmpeg',['-v','error','-i',__dirname+'/'+file,'-vf','fps=30',
  '-pix_fmt','rgba','-f','rawvideo','-'],{stdio:['ignore','pipe','inherit']})
 const [[status],points]=await Promise.all([once(video,'close'),trackFrames(video.stdout,...disc)])
 assert.equal(status,0)
 return points
}
async function analyze(){
 const [x,y,radius]=center()
 const points=await decode('bench-demo.mp4',x,y,radius)
 assert.equal(points.length,270)
 assert.deepEqual([0,42,72,102,120,165,177,204,234,269].map(i=>[points[i].x,points[i].y]),
  [[240,158],[320,118],[362,238],[362,238],[320,118],[362,238],[362,238],[320,118],[320,110],[240,158]])
 // Controlar también el recorte posterior al despegue y previo al rack.
 for(const trace of [points,points.slice(42,225)]){
  const reps=detect(trace,45/200/radius,.08,false,true)
  assert.equal(reps.length,2)
  for(const [i,r] of reps.entries()){
   assert.ok(!r.reason,r.reason)
   assert.equal(r.t,[3.4,5.9][i])
   assert.equal(r.dist,.30)
   assert.ok(Math.abs(r.duration-[.60,.90][i])<1e-6)
   assert.ok(Math.abs(r.mean-[.50,1/3][i])<1e-6)
  }
 }
 console.log('Demo de banca OK · 2 × 30 cm · 0,500 y 0,333 m/s')
 const deadlift=await decode('deadlift-demo.mp4',320,360,90)
 assert.equal(deadlift.length,240)
 const pulls=detect(deadlift,45/200/90,.14,false,false,true)
 assert.equal(pulls.length,2)
 const slowdowns=pulls.map(rep=>BARRA_STICKING.detect(deadlift,.0025,rep))
 assert.equal(slowdowns[0],null)
 assert.ok(slowdowns[1] && Math.abs(slowdowns[1].cm-27.5)<3)
 for(const [i,r] of pulls.entries()){
  assert.ok(!r.reason,r.reason)
  assert.equal(r.t,[.8,4][i])
  assert.equal(r.dist,.55)
  assert.ok(Math.abs(r.duration-[1.1,1.5][i])<1e-6)
  assert.ok(Math.abs(r.mean-[.50,11/30][i])<1e-6)
 }
 console.log('Demo de peso muerto OK · 2 × 55 cm · 0,500 y 0,367 m/s')
}
analyze().catch(error=>{console.error(error);process.exitCode=1})

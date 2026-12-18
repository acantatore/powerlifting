// Run with node test.cjs from barra-vbt. Requires ffmpeg on PATH.
const fs=require('node:fs'),assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const src=fs.readFileSync(__dirname+'/app.js','utf8')
const build=new Function('canvas','rearView','marks',
 src.slice(src.indexOf('function tracker('),src.indexOf('async function run('))+
 src.slice(src.indexOf('function detect('),src.indexOf('function calculate('))+
 ';return {tracker,detect}')
for(const rear of [false,true]){
 const width=rear?448:640
 const marks=[[320,16],[320,196],[383,106]]
 const {tracker,detect}=build({width:640,height:480},rear,marks)
 const video=spawnSync('ffmpeg',['-v','error','-i',__dirname+'/demo.mp4','-vf','scale='+width+':480,pad=640:480:(ow-iw)/2:0','-pix_fmt','rgba','-f','rawvideo','-'],{maxBuffer:300e6})
 assert.equal(video.status,0,video.error?.message||video.stderr?.toString())
 const track=tracker(video.stdout,320,106,90)
 const p=Array.from({length:210},(_,i)=>({t:i/30,...track(video.stdout.subarray(i*640*480*4))}))
 if(!rear){
  // Run the bench detector on the actual tracked demo pixels, both full
  // length and trimmed. This fixture is simulated, not athlete footage.
  for(const trace of [p,p.slice(8,-4)]){
   const bench=detect(trace,.0025,.08,false)
   assert.equal(bench.length,2)
   assert.ok(bench.every(r=>!r.reason))
   assert.ok(Math.abs(bench[0].mean-.5)<.04)
   assert.ok(Math.abs(bench[1].mean-.357)<.04)
  }
  console.log('Bench demo OK (full and trimmed)')
 }
 const rs=detect(p,.0025,.14,rear)
 assert.equal(rs.length,2)
 assert(Math.abs(rs[0].mean-.50)<.04)
 assert(Math.abs(rs[1].mean-.357)<.04)
 const unrack=Array.from({length:30},(_,i)=>({t:i/30,y:180-3*i}))
 assert.equal(detect(unrack,.0025,.14,rear).length,rear?0:1)
 console.log(rear?'Rear 3/4 OK':'Side OK')
}

// Run with node test-disc.cjs. The clips go through the detector as RGBA,
// without passing the coordinates used by the built-in demos.
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const detect=require('./disc-detector.js')
const width=640,height=480
function near(actual,expected,tolerance=2){
 assert(Math.abs(actual-expected)<=tolerance,actual+' differs from '+expected)
}
for(const [name,x,y,rear] of [
 ['demo',320,106,false],['bench-demo',240,158,false],
 ['deadlift-demo',320,360,false],['demo',320,106,true]
]){
 const data=execFileSync('ffmpeg',['-loglevel','error','-i',__dirname+'/'+name+'.mp4','-frames:v','1',
  ...rear?['-vf','scale=448:480,pad=640:480:(ow-iw)/2:0']:[],'-pix_fmt','rgba','-f','rawvideo','-'],{maxBuffer:2e6})
 const plates=detect({data,width,height,rear})
 assert.equal(plates.length,1,name)
 const [plate]=plates
 near(plate.x,x);near(plate.y,y);near(plate.r,90);near(plate.rx,rear?63:90)
}
function frame(discs,noise=0){
 const data=new Uint8ClampedArray(4*width*height)
 let seed=75
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=(y*width+x)*4
  let l=104+Math.floor(y/47)*3+x/20
  if(x%106<6)l=45
  for(const [u,v,r,a=1] of discs){
   const d=Math.hypot((x-u)/a,y-v)/r
   if(d<=1)l=d>.96?65:d>.35?32:d>.23?74:d>.11?170:24
  }
  seed=(seed*16807)%2147483647
  data[i]=data[i+1]=data[i+2]=l+(seed/2147483647-.5)*noise
 }
 return {width,height,data}
}
// Rack, dark plates, hub and an inner ring. Require two distinct candidates.
for(const noise of [0,35]){
 const plates=detect(frame([[140,210,78],[470,150,64]],noise))
 assert.equal(plates.length,2)
 near(plates[0].x,140);near(plates[0].r,78)
 near(plates[1].x,470);near(plates[1].r,64)
}
assert.deepEqual(detect(frame([],60)),[])
assert.deepEqual(detect(frame([[240,200,10]])),[])
assert.deepEqual(detect(frame([[0,120,80]])),[])
assert.deepEqual(detect({width,height,data:new Uint8Array(width*height*4)}),[])
console.log('Plate calibration OK: squat, bench, deadlift, rear, multiple, noise, small and partial plates')

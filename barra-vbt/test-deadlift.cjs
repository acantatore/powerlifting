// Trayectorias sintéticas a 30 Hz. Cada tramo indica cuadros y altura final en cm.
const assert=require('node:assert/strict')
const src=require('node:fs').readFileSync(__dirname+'/app.js','utf8')
const detect=new Function(src.slice(src.indexOf('function detect('),src.indexOf('function calculate('))+';return detect')()
function pull(segments,loss=-1){
 const p=[{t:0,x:0,y:0}]
 for(const [n,h] of segments){
  const y=p.at(-1).y
  for(let j=1;j<=n;j++)p.push({t:p.length/30,x:p.length,y:y+(-h-y)*j/n,lost:p.length===loss})
 }
 return detect(p,.01,.14,false,false,true)
}
const floor=[[60,0]]
const one=[...floor,[30,50],[15,50],[12,0]]
assert.deepEqual(pull([...floor,[15,3],[15,0],[10,12],[10,0]]),[])
const [rep]=pull(one)
assert.deepEqual([rep.a,rep.b,rep.reason],[60,90,undefined])
assert.equal(rep.mean,.5)
const paused=pull([...floor,[15,25],[45,25],[15,50],[15,50],[12,0]])
assert.equal(paused.length,1)
assert.deepEqual([paused[0].a,paused[0].b,paused[0].reason],[60,135,undefined])
assert.equal(paused[0].mean,.2)
for(const bounce of [[],[[2,2],[2,1],[300,1]]]){
 const reps=pull([...one,...bounce,[30,50],[12,50]])
 const start=117+bounce.reduce((s,[n])=>s+n,0)
 assert.deepEqual(reps.map(r=>[r.a,r.b,r.reason]),[[60,90,undefined],[start,start+30,undefined]])
}
assert.match(pull([[24,35],[10,0]])[0].reason,/Bloqueo dudoso/)
assert.match(pull([[24,35]])[0].reason,/Bloqueo dudoso/)
assert.match(pull([[24,35],[6,28],[24,50],[15,50]])[0].reason,/Reversión/)
assert.match(pull(one,71)[0].reason,/seguimiento/)
assert.equal(pull(one,10)[0].reason,undefined)
assert.equal(pull([[30,50],[8,50]])[0].reason,undefined)
assert.match(pull([[30,50],[7,50]])[0].reason,/Bloqueo dudoso/)

// El disco tiene contraste en el anillo y el centro liso. El seguimiento
// debe usar la superficie del disco, sin depender de la textura central.
const canvas={width:180,height:180}
const tracker=new Function('canvas','rearView',src.slice(src.indexOf('function tracker('),src.indexOf('async function run('))+';return tracker')(canvas,false)
function frame(cx,cy){
 const pixels=new Uint8Array(canvas.width*canvas.height*4)
 for(let y=cy-30;y<=cy+30;y++)for(let x=cx-30;x<=cx+30;x++){
  const radius=Math.hypot(x-cx,y-cy)
  const shade=radius<20?55:radius<30?190:0
  const i=(y*canvas.width+x)*4
  pixels.fill(shade,i,i+3)
 }
 return pixels
}
const track=tracker(frame(80,125),80,125,30,true)
for(let i=1;i<=40;i++){
 const x=80+Math.min(i,10),y=125-4*Math.min(i,40-i)
 assert.deepEqual(track(frame(x,y)),{x,y})
}
console.log('Peso muerto OK')

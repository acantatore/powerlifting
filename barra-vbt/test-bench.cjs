const assert=require('node:assert/strict')
const src=require('node:fs').readFileSync(__dirname+'/app.js','utf8')
const detect=new Function(src.slice(src.indexOf('function detect('),src.indexOf('function calculate('))+';return detect')()
function bench(segments,loss=-1){
 const p=[{t:0,y:0}]
 for(const [n,h] of segments){
  const y=p.at(-1).y
  for(let j=1;j<=n;j++)p.push({t:p.length/30,y:y+(-h-y)*j/n,lost:p.length===loss})
 }
 return detect(p,.01,.08,false)
}
const control=[[15,0],[30,-30],[30,-30],[18,0],[30,0]]
const rack=[...control,[9,2],[15,2]]
const unrack=[[15,0],[12,10],[15,10],[30,-20],[30,-20],[18,10],[30,10]]
for(const [path,end] of [[control,93],[rack,93],[unrack,120]]){
 const rs=bench(path)
 assert.equal(rs.length,1)
 const [r]=rs
 assert.ok(!r.reason)
 assert.equal(r.b,end)
 assert.ok(Math.abs(r.duration-.6)<1e-6)
 assert.ok(Math.abs(r.mean-.5)<1e-6)
}
const base=control.slice(0,3)
const reversal=bench([...base,[9,-16],[9,-21],[12,0],[30,0]])
assert.equal(reversal.length,1)
assert.match(reversal[0].reason,/Reversión/)
assert.match(bench([...base,[9,-18]])[0].reason,/Incompleta/)
assert.match(bench([[18,30],[30,30]])[0].reason,/descenso/)
assert.match(bench(control,82)[0].reason,/seguimiento/)
for(const pause of [0,300]){
 const rs=bench([[15,0],[30,-30],[pause,-30],[18,0],[6,0],[30,-30],[18,0],[15,0]])
 assert.equal(rs.length,2)
 for(const r of rs){assert.ok(!r.reason);assert.equal(r.b-r.a,18)}
}
console.log('Banca OK')

// Ejercitar los mismos manejadores de revisión sin navegador.
const elements={}
const $=id=>elements[id]??={}
const points=Array.from({length:90},(_,i)=>({t:i/30,y:-i}))
const editor=new Function('$','points',`
 let all=[],reps=[],scale=.01,lift='Banca',rearView=false,unsaved=false
 function render(){}
 function move(){}
 ${src.slice(src.indexOf('function detect('),src.indexOf('function render('))}
 original=[measure(points,scale,0,20),measure(points,scale,40,60)]
 restoreReps()
 selected=all[0]
 return ()=>({all,reps,original})
`)($,points)
const second=editor().reps[1]
$('aNext').onclick()
assert.deepEqual(editor().reps,[second])
assert.equal(editor().original[0].a,0)
$('include').onclick()
assert.equal(editor().reps[0].a,1)
assert.equal(editor().reps[1],second)
$('exclude').onclick()
assert.deepEqual(editor().reps,[second])
$('include').onclick()
assert.equal(editor().reps[0].a,1)
$('merge').onclick()
assert.equal(editor().all.length,1)
assert.equal(editor().reps.length,0)
console.log('Revisión OK')

// En peso muerto de perfil el ascenso inicial sigue contando sin descenso.
// En sentadilla a ¾ trasero la misma salida del rack sigue descartada.
const pull=Array.from({length:31},(_,i)=>({t:i/30,y:-i}))
assert.equal(detect(pull,.01,.14,false).length,1)
assert.equal(detect(pull,.01,.14,true).length,0)

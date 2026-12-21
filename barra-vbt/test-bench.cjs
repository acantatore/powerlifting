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

// Una pausa cerca del bloqueo todavía puede ser parte del empuje (#11).
const fromChest=unrack.slice(0,5)
const toRack=[[20,10],[9,12],[15,12]]
const continued=[...fromChest,[18,7],[3,7],[6,10],...toRack]
for(const [path,frames] of [
 [continued,27],
 [[...fromChest,[18,10],...toRack],18],
 [[...fromChest,[18,9],[15,9],[4,10],...toRack],37]
]){
 const rs=bench(path)
 assert.equal(rs.length,1)
 const [r]=rs
 assert.ok(!r.reason)
 assert.deepEqual([r.a,r.b],[102,102+frames])
 assert.ok(Math.abs(r.dist-.30)<1e-6)
 assert.ok(Math.abs(r.duration-frames/30)<1e-6)
 assert.ok(Math.abs(r.mean-.30/(frames/30))<1e-6)
}
for(const tail of [[[9,-1],[15,-1]],[]]){
 const rs=bench([...fromChest,[18,7],[10,7],...tail])
 assert.equal(rs.length,1)
 assert.match(rs[0].reason,/Incompleta/)
 if(tail.length)assert.match(rs[0].reason,/Reversión/)
}
assert.match(bench(continued,125)[0].reason,/seguimiento/)
// Alrededor de los 5 mm de tolerancia respecto de la altura inicial.
for(const [height,confirmed] of [[9.6,true],[9.4,false]]){
 const rs=bench([...fromChest,[18,height],[20,height]])
 assert.equal(rs.length,1)
 assert.equal(!rs[0].reason,confirmed)
}
// En una salida lenta de la pausa, 1,7 mm en el último cuadro ya cabe
// en el margen de estabilidad (2 mm en 100 ms).
const slow=bench([...fromChest,[18,9],[15,9],[6,10],...toRack])
assert.equal(slow.length,1)
assert.ok(!slow[0].reason)
assert.ok(Math.abs(slow[0].b-141)<=1)
assert.ok(Math.abs(slow[0].dist-.3)<=.002)
// Un cambio de sentido sin pausa también llega al bloqueo. La media
// móvil recorta varios milímetros de la altura real en ese cuadro.
const consecutive=bench([...fromChest,[18,10],[30,-20],[18,10],...toRack])
assert.deepEqual(consecutive.map(r=>[r.a,r.b,r.reason]),[[102,120,undefined],[150,168,undefined]])
// La siguiente bajada completa separa dos empujes, aunque el primero no
// llegue al bloqueo. Su altura no debe convertirse en una referencia nueva.
for(const height of [8,10]){
 const rs=bench([...fromChest,[18,8],[12,8],[30,-20],[18,height],[12,height]])
 assert.deepEqual(rs.map(r=>[r.a,r.b]),[[102,120],[162,180]])
 assert.match(rs[0].reason,/Incompleta/)
 assert.equal(!rs[1].reason,height===10)
}
// Una caída parcial y una nueva aceleración siguen en el mismo empuje.
const failedThenResumed=bench([...fromChest,[18,8],[12,-5],[18,10],...toRack])
assert.equal(failedThenResumed.length,1)
assert.match(failedThenResumed[0].reason,/Reversión/)
console.log('Banca: pausa antes del bloqueo y devolución al rack OK')

// Ejercitar los mismos manejadores de revisión sin navegador.
const elements={}
const $=id=>elements[id]??={}
const points=Array.from({length:90},(_,i)=>({t:i/30,y:-i}))
const editor=new Function('$','points','v',`
 let all=[],reps=[],scale=.01,lift='Banca',rearView=false,unsaved=false
 function render(){}
 function move(){}
 ${src.slice(src.indexOf('function detect('),src.indexOf('function render('))}
 original=[measure(points,scale,0,20),measure(points,scale,40,60)]
 restoreReps()
 selected=all[0]
 return ()=>({all,reps,original,restoreReps})
`)($,points,{currentTime:1})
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
const identity=editor().all
$('split').onclick()
assert.equal(editor().all.length,2)
assert.equal(editor().reps.length,0)
assert.equal(editor().all[0].b,30)
assert.equal(editor().all[1].a,30)
editor().restoreReps()
assert.equal(editor().all,identity)
assert.deepEqual(editor().reps,editor().original)
console.log('Revisión OK')

// En peso muerto de perfil el ascenso inicial sigue contando sin descenso.
// En sentadilla a ¾ trasero la misma salida del rack sigue descartada.
const pull=Array.from({length:31},(_,i)=>({t:i/30,y:-i}))
assert.equal(detect(pull,.01,.14,false).length,1)
assert.equal(detect(pull,.01,.14,true).length,0)

// La barra puede seguir moviéndose milímetros durante el bloqueo.
const drift=bench([...base,[18,0],[30,.3],[10,2],[15,2]])
assert.equal(drift.length,1)
assert.ok(!drift[0].reason)
assert.equal(drift[0].b,93)
assert.ok(Math.abs(drift[0].mean-.5)<1e-6)
const early=bench([...base,[6,-24],[6,-30],[18,0],[30,0]])
assert.equal(early.length,1)
assert.match(early[0].reason,/Reversión/)
// El despegue puede ser menor al umbral de detección de un empuje.
const partial=bench([[15,0],[12,6],[15,6],[30,-24],[30,-24],[18,2],[20,2]])
assert.match(partial[0].reason,/Incompleta/)
const cut=bench([...base,[6,-24]])
assert.equal(cut.length,1)
assert.match(cut[0].reason,/Incompleta/)
// Un bloqueo que deriva no debe modificar la siguiente repetición.
const pair=bench([...base,[18,0],[30,.3],[30,-30],[18,0],[30,0]])
assert.deepEqual(pair.map(r=>[r.a,r.b,r.reason]),[[75,93,undefined],[153,171,undefined]])
console.log('Banca: deriva, reversión temprana y cortes OK')

// El último cuadro válido y el centro remarcado delimitan la pérdida.
// Sólo debe quedar pendiente la repetición afectada.
for(const rear of [false,true]){
 const trace=Array.from({length:121},(_,i)=>({t:i/30,y:30-Math.abs(i%60-30)}))
 const clean=detect(trace,.01,.14,rear)
 assert.equal(clean.length,2)
 for(const [index,frame] of [[0,45],[1,105]]){
  const recovered=trace.map((p,i)=>i===frame-1?{...p,lost:true,lossTime:frame/30}:i===frame?{...p,lost:true}:p)
  const rs=detect(recovered,.01,.14,rear)
  assert.equal(rs.length,2)
  assert.equal(rs[index].reason,'Pérdida de seguimiento · '+(frame/30).toFixed(2)+' s')
  assert.deepEqual(rs[1-index],clean[1-index])
 }
}
const interrupted=pull.map((p,i)=>({...p,lost:i===15}))
assert.match(detect(interrupted,.01,.14,false)[0].reason,/seguimiento/)
console.log('Pérdida de seguimiento en sentadilla y peso muerto OK')

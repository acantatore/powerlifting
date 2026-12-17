function metrics(rs,c){
 let best=0,loss=[],mean=0,peak=0,hit=0,first=null
 rs.forEach((r,i)=>{
  best=Math.max(best,r.mean);peak=Math.max(peak,r.peak);mean+=r.mean
  let vl=(1-r.mean/best)*100
  loss.push(vl)
  if(c.goal&&r.mean>=c.goal)hit++
  if(c.limit&&first===null&&vl+1e-8>=c.limit)first=i+1
 })
 return {...c,best,peak,mean:mean/(rs.length||1),loss,hit,first,n:rs.length,volume:c.kg*rs.length,intensity:c.rm?100*c.kg/c.rm:null}
}
function model(data,v){
 let map=new Map()
 for(let {kg,best} of data)map.set(kg,Math.max(best,map.get(kg)||0))
 let pairs=[...map],n=pairs.length
 if(n<3)return {n}
 let x=0,y=0,xx=0,xy=0,yy=0
 for(let [a,b] of pairs){x+=a/n;y+=b/n}
 for(let [a,b] of pairs){xx+=(a-x)**2;xy+=(a-x)*(b-y);yy+=(b-y)**2}
 let slope=xy/xx,intercept=y-x*slope
 if(!(slope<0))return {n,invalid:true}
 let r2=xy*xy/(xx*yy),max=Math.max(...map.keys()),min=Math.min(...map.keys())
 let estimate=v?(v-intercept)/slope:null
 return {n,slope,intercept,r2,max,min,estimate:v&&r2>=.8&&estimate>=max&&estimate<=max*1.5&&min<=.85*max?estimate:null}
}
const num=id=>$(id).value&&$(id).checkValidity()?Number($(id).value):null
const configValues=()=>Object.fromEntries(['goal','limit','kg','rm','rpe','mvt'].map(k=>[k,num(k)]))
let entries=[]
const key=()=>'barra.2.'+lift+(rearView?'.rear':'')
function persist(){
 const {goal,limit,rm,mvt}=configValues()
 try{localStorage.setItem(key(),JSON.stringify({entries,goal,limit,rm,mvt}));return true}
 catch{$('notice').textContent='No hay almacenamiento local disponible. Descargá el CSV antes de salir.';return false}
}
function loadProfile(){
 let d={goal:.42,limit:20}
 try{d=JSON.parse(localStorage.getItem(key()))||d}catch{}
 entries=d.entries||[]
 for(let id of ['goal','limit','rm','mvt'])$(id).value=d[id]??''
 $('saved').textContent=''
 profile()
}
function profile(){
 let {goal,limit,mvt}=configValues()
 $('badge').textContent=lift+(rearView?' ¾':'')+' · '+(goal?fmt(goal)+' m/s':'Sin objetivo')+' · '+(limit?limit+' % de pérdida':'Sin límite')
 for(let b of $('targets').children)b.classList.toggle('sel',+b.value===goal)
 let fit=model(entries,mvt)
 let result=fit.n<3?'Faltan '+(3-fit.n)+' cargas distintas para calcular tu perfil.':fit.invalid?'La velocidad no disminuye con la carga. Revisá los registros.':
 'Ajuste R² '+fmt(fit.r2)+' · '+fit.n+' cargas · '+fmt(fit.slope*10)+' m/s por cada 10 kg adicionales.'+
 (fit.estimate?' <strong>1RM estimado ≈ '+Math.round(fit.estimate)+' kg</strong>':!mvt?' Ingresá tu velocidad personal a 1RM para estimarlo.':' Estimación omitida. Se exige R² ≥ 0,80, un rango de al menos 15 % de la carga mayor y una estimación entre 100 % y 150 % de esa carga.')
 $('fit').innerHTML=result
 $('history').replaceChildren()
 entries.forEach((e,i)=>{
 let div=document.createElement('div');div.className='row wrap'
 div.textContent=e.date+' · '+e.kg+' kg · '+fmt(e.best)+' m/s'+(e.n?' · '+e.n+' rep. · pérdida '+fmt(e.loss)+' %':'')+(e.rpe?' · RPE '+e.rpe:'')
 let b=document.createElement('button');b.textContent='Quitar'
 b.onclick=()=>{entries.splice(i,1);persist();profile();$('saved').textContent=''}
 div.append(b);$('history').prepend(div)
 })
}
for(let v of [.32,.42,.51,.59]){
 let b=document.createElement('button');b.textContent=fmt(v)+' m/s';b.value=v
 b.onclick=()=>{$('goal').value=v;refresh()};$('targets').append(b)
}
function refresh(){persist();profile();if(points.length&&!busy)render()}
for(let id of ['goal','limit','rm','mvt','kg'])$(id).oninput=refresh
$('edit').onclick=()=>{$('config').open=true;$('config').scrollIntoView({behavior:'smooth'})}
function save(e){
 entries.push({...e,date:new Date().toLocaleDateString('es-AR')})
 let ok=persist();profile();return ok
}
$('add').onclick=()=>{
 if(!num('mass')||!num('speed')){$('notice').textContent='Completá la carga y la velocidad media con valores válidos.';return}
 $('notice').textContent='';save({kg:num('mass'),best:num('speed')});$('mass').value=$('speed').value=''
}
let reviewSeq = 0;
let saveBusy=false, lastSnap=null;
$('saveSet').onclick=async()=>{
 let m=metrics(reps,configValues())
 if(!m.kg||!m.n||example||warning)return
 if(!$('rpe').reportValidity())return
 if(saveBusy)return /* lock in-flight: una única llamada por revisión */
 if(save({kg:m.kg,best:m.best,n:m.n,loss:m.loss.at(-1),rpe:m.rpe})){
  /* Snapshot inmutable ANTES de cualquier await: view serializable, reps y
     métricas congeladas; id estable por revisión (se reusa sólo en reintentos).
     Unidades de schema: startS/durationS en segundos, travelCm en cm. Se
     conserva la secuencia original all[] con marca de inclusión y las reps
     excluidas por separado. */
  const rep=r=>({meanMs:r.mean,peakMs:r.peak,startS:r.t,travelCm:r.dist*100,durationS:r.duration})
  const marked=all.map((r,i)=>Object.assign(rep(r),{seq:i+1,included:reps.includes(r)}))
  const snap={
   id:'rev-'+Date.now()+'-'+(++reviewSeq),
   view:viewName(),
   loadKg:m.kg, rpe:m.rpe,
   bestMeanMs:m.best, n:m.n, lossPct:m.loss.at(-1),
   lift, variation:(activeSession&&activeSession.variation)||null,
   calibDiameterCm:Number($('diam').value)||null,
   analysisStatus:example?'simulated':warning?'partial':'complete',
   algorithmVersion:(self.BARRA_ALGO_VERSION||null),
   targetVelocityMs:num('goal'), lossLimitPct:num('limit'), ref1RM:num('rm'),
   all:marked,
   excluded:marked.filter(x=>!x.included),
   reps:marked.filter(x=>x.included)
  };
  lastSnap=snap
  saveBusy=true
  try{
   await persistReviewedSet(snap)
   /* saved se marca SOLO tras el commit de la transacción de sesión. */
   if(window.BARRA_MARK_SAVED)window.BARRA_MARK_SAVED()
   $('saved').textContent='Serie guardada en '+lift;$('saveSet').disabled=true
  }catch(e){
   $('saved').textContent='Perfil guardado; la serie de sesión falló ('+(e&&e.message||'error')+'). Reintentá con Guardar serie.'
  }finally{saveBusy=false}
 }
}
/* Persiste la serie revisada en el store de sesiones. El id es estable por
   revisión: los reintentos (mismo id) sobreescriben en vez de duplicar; se
   reintenta hasta 3 veces antes de fallar. Sin sesión activa el guardado es
   sólo de perfil: no se crean filas huérfanas de sesión. */
async function persistReviewedSet(snap){
 if(!self.BARRA_SESSIONS||!self.BARRA_IDB)return true
 if(!activeSession)return true
 const adapter=await BARRA_IDB.open()
 const sessionId=activeSession.id
 /* Un bloque por lift/variación: si la sesión no tiene uno para este lift, se
    crea (ordenado) y se liga, en vez de reusar el bloque inicial de otro lift. */
 let blockId=activeSession.blockId
 const blocks=(await adapter.all('blocks')).filter(b=>b.sessionId===sessionId)
 let blk=blocks.find(b=>b.lift===snap.lift&&(b.variation||null)===(snap.variation||null))
 if(!blk){
  blk={id:BARRA_SESSIONS.newId('blk'),sessionId,lift:snap.lift,variation:snap.variation||null,position:blocks.length+1}
  await adapter.put('blocks',blk)
 }
 blockId=blk.id
 let err
 for(let i=0;i<3;i++){
  try{
   await BARRA_SESSIONS.saveReviewedSet(adapter,sessionId,{
    blockId,loadKg:snap.loadKg,view:snap.view,lift:snap.lift,variation:snap.variation,
    calibDiameterCm:snap.calibDiameterCm,analysisStatus:snap.analysisStatus,
    algorithmVersion:snap.algorithmVersion,targetVelocityMs:snap.targetVelocityMs,
    lossLimitPct:snap.lossLimitPct,ref1RM:snap.ref1RM,
    rpe:snap.rpe,bestMeanMs:snap.bestMeanMs,n:snap.n,lossPct:snap.lossPct
   },snap.all,snap.id) /* snap.all conserva reps excluidas con su flag */
   return true /* recién ahora cuenta como guardada: la tx ya hizo commit */
  }catch(e){err=e}
 }
 throw err
}
/* Reintento manual de la última revisión fallida (reusa el mismo id estable). */
window.BARRA_RETRY_LAST_SET=()=>lastSnap?persistReviewedSet(lastSnap):Promise.resolve(false)
let activeSession=null
let sessionBusy=false
/* Elección explícita resume/new cuando hay sesión activa: usa el diálogo
   #sessionDialog (#btnResume/#btnNewSession) si existe; si no, cae a confirm. */
function askSessionMode(){
 const dlg=$('sessionDialog'),bR=$('btnResume'),bN=$('btnNewSession')
 if(dlg&&bR&&bN)return new Promise(res=>{
  dlg.hidden=false
  bR.onclick=()=>{dlg.hidden=true;res('resume')}
  bN.onclick=()=>{dlg.hidden=true;res('new')}
 })
 return Promise.resolve(confirm('Hay una sesión activa. ¿Reanudarla o empezar una nueva?')).then(ok=>ok?'resume':'new')
}
const _ns=$('newSession');
if(_ns)_ns.onclick=async()=>{
 if(!self.BARRA_SESSIONS||!self.BARRA_IDB)return
 if(sessionBusy)return /* lock in-flight: una sola creación a la vez */
 sessionBusy=true;$('newSession').disabled=true
 try{
  const adapter=await BARRA_IDB.open()
  let mode='new'
  if(activeSession)mode=await askSessionMode()
  if(mode==='resume'&&activeSession){
   $('sessionStatus').textContent='Sesión activa '+activeSession.id+' (reanudada)'
   return
  }
  const {session,block}=await BARRA_SESSIONS.createSession(adapter,{lift})
  activeSession=session
  activeSession.blockId=block.id /* el bloque inicial queda ligado a la sesión */
  $('sessionStatus').textContent='Sesión activa '+session.id
 }catch(e){
  $('sessionStatus').textContent='No se pudo crear la sesión: '+(e&&e.message||'error')
 }finally{
  sessionBusy=false;$('newSession').disabled=false /* el lock se suelta acá, no en un render */
 }
}
const _fs=$('finishSession');
if(_fs)_fs.onclick=async()=>{
 if(!activeSession)return
 try{
  const adapter=await BARRA_IDB.open()
  await BARRA_SESSIONS.finishSession(adapter,activeSession.id)
  $('sessionStatus').textContent='Sesión '+activeSession.id+' terminada'
  activeSession=null
 }catch(e){}
}
/* Métricas de una sesión: volumen, reps incluidas y cantidad de sets, más las
   relaciones (bloques/sets/reps) para edición, borrado y comparación. */
async function sessionMetrics(adapter,s){
 const st=BARRA_SESSIONS.createStore(adapter)
 /* El índice blocks.sessionId no existe en el schema real (sólo sets.blockId y
    reps.setId): se recorre con all() y se filtra por relación, sin índice. */
 const blocks=(await adapter.all('blocks')).filter(b=>b.sessionId===s.id)
 let sets=[]
 for(const b of blocks)sets=sets.concat(await st.setsOf(b.id))
 let reps=[]
 for(const x of sets)reps=reps.concat(await st.repsOf(x.id))
 return {blocks,sets,reps,volume:BARRA_SESSIONS.sessionVolume(blocks,sets,reps),n:BARRA_SESSIONS.includedReps(reps).length}
}
/* Renderiza el historial en #sessionHistory con métricas y acciones; los
   botones usan delegación de eventos sobre data-act (ver _sh.onclick). */
async function renderHistory(adapter){
 const ol=$('sessionHistory')
 if(!ol)return
 const hist=await BARRA_SESSIONS.listHistory(adapter)
 ol.replaceChildren()
 for(const s of hist){
  const m=await sessionMetrics(adapter,s)
  let li=document.createElement('li')
  li.textContent=s.id+' · '+(s.lift||'—')+' · '+(s.status||'')+' · '+(s.startedAt||'')+
   ' · Volumen '+fmt(m.volume)+' kg · '+m.n+' reps · '+m.sets.length+' sets'
  for(const [act,label] of [['resume','Reanudar'],['reopen','Reabrir'],['edit','Editar'],['delete','Borrar'],['compare','Comparar']]){
   let b=document.createElement('button');b.textContent=label;b.dataset.act=act;b.dataset.id=s.id
   li.append(b)
  }
  ol.append(li)
 }
}
const _hs=$('histSessions');
if(_hs)_hs.onclick=async()=>{
 if(!self.BARRA_SESSIONS||!self.BARRA_IDB)return
 const ol=$('sessionHistory')
 try{
  const adapter=await BARRA_IDB.open()
  await renderHistory(adapter)
  ol.hidden=!ol.hidden
 }catch(e){}
}
/* Delegación de eventos del historial: resume/reopen/edit/delete/compare. */
const _sh=$('sessionHistory');
if(_sh)_sh.onclick=async e=>{
 const b=e.target&&e.target.closest?e.target.closest('button[data-act]'):null
 if(!b||!self.BARRA_SESSIONS||!self.BARRA_IDB)return
 const act=b.dataset.act,id=b.dataset.id
 try{
  const adapter=await BARRA_IDB.open()
  const hist=await BARRA_SESSIONS.listHistory(adapter)
  const s=hist.find(x=>x.id===id)
  if(!s)return
  if(act==='resume'){
   activeSession=s
   const m=await sessionMetrics(adapter,s)
   activeSession.blockId=m.blocks.length?m.blocks[0].id:null
   $('sessionStatus').textContent='Sesión activa '+s.id+' (reanudada)'
  }else if(act==='reopen'){
   /* Reabrir cierra cualquier otra sesión activa para no violar la invariante. */
   const others=(await adapter.all('sessions')).filter(x=>x.status==='active'&&x.id!==s.id)
   for(const o of others)await BARRA_SESSIONS.finishSession(adapter,o.id)
   s.status='active';s.finishedAt=null
   await BARRA_SESSIONS.createStore(adapter).putSession(s)
   activeSession=s
   const m=await sessionMetrics(adapter,s)
   activeSession.blockId=m.blocks.length?m.blocks[0].id:null
   $('sessionStatus').textContent='Sesión '+s.id+' reabierta'
  }else if(act==='edit'){
   const m=await sessionMetrics(adapter,s)
   const last=m.sets[m.sets.length-1]
   if(!last){$('sessionStatus').textContent='La sesión '+s.id+' no tiene sets para editar';return}
   const v=prompt('Nueva carga (kg) para el set '+last.id,last.loadKg)
   if(v===null)return
   await BARRA_SESSIONS.editSet(adapter,last.id,{loadKg:Number(v)||null})
  }else if(act==='delete'){
   if(!confirm('¿Borrar la sesión '+s.id+' con sus bloques, sets y reps?'))return
   await BARRA_SESSIONS.deleteSession(adapter,s.id)
   if(activeSession&&activeSession.id===s.id)activeSession=null
   $('sessionStatus').textContent='Sesión '+s.id+' borrada'
  }else if(act==='compare'){
   const other=prompt('ID de la sesión con la que comparar '+s.id)
   if(!other)return
   const t=hist.find(x=>x.id===other)
   if(!t){$('sessionStatus').textContent='No existe la sesión '+other;return}
   const [A,B]=await Promise.all([sessionMetrics(adapter,s),sessionMetrics(adapter,t)])
   const r=BARRA_SESSIONS.compareSessions({blocks:A.blocks,sets:A.sets,reps:A.reps},{blocks:B.blocks,sets:B.sets,reps:B.reps})
   const box=$('sessionCompare')
   if(box){
    box.hidden=false
    /* El aviso de mezcla NO descarta los deltas: se concatenan siempre, y los
       delta null (reps excluidas) se muestran como '—' vía fmt. */
    box.textContent=(r.algoMismatch?'Ojo: mezcla de versiones de algoritmo. ':'')+
     r.matched.map(x=>x.key+': Δ mejor media '+fmt(x.deltaBestMeanMs)+' m/s · Δ volumen '+fmt(x.deltaVolumeKg)+' kg').join(' · ')+
     (r.unmatched.length?' · '+r.unmatched.length+' grupo(s) sin par':'')
   }
  }
  await renderHistory(adapter)
 }catch(e){$('sessionStatus').textContent='Error en la acción: '+(e&&e.message||'error')}
}
const _expSessions=$('expSessions');
if(_expSessions)_expSessions.onclick=async()=>{
 if(!self.BARRA_SESSIONS||!self.BARRA_IDB)return
 try{
  const adapter=await BARRA_IDB.open()
  const st=BARRA_SESSIONS.createStore(adapter)
  const doc=await st.exportAll()
  const csv=BARRA_SESSIONS.toCSV(doc)
  const blob=new Blob([csv],{type:'text/csv'});const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);a.download='sesiones.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
 }catch(e){}
}
function extra(m,i){
 let v=reps[i].mean
 return [fmt(m.loss[i]),m.goal?fmt(v-m.goal):'—',m.kg?Math.round(m.kg*9.81*v):'—']
}
function showMetrics(m){
 $('stats').replaceChildren();$('bars').replaceChildren()
 $('saveSet').disabled=!!(example||warning||!m.kg||!m.n)
 $('saved').textContent=example?'El ejemplo no se guarda en el perfil.':warning?'Serie parcial.':!m.kg?'Ingresá la carga total para ver potencia y guardar la serie.':''
 if(!m.n){$('summary').textContent='Sin repeticiones';return}
 let list=[['Mejor media',fmt(m.best)+' m/s'],['Media de la serie',fmt(m.mean)+' m/s'],['Pico máximo',fmt(m.peak)+' m/s'],['Pérdida final',m.n>1?fmt(m.loss.at(-1))+' %':'—']]
 if(m.kg)list.push(['Volumen',+m.volume.toFixed(2)+' kg'],['Potencia media¹',Math.round(m.kg*9.81*m.mean)+' W'])
 if(m.intensity)list.push(['Carga / 1RM',fmt(m.intensity)+' %'])
 $('stats').innerHTML=list.map(([a,b])=>'<div><small>'+a+'</small><b>'+b+'</b></div>').join('')
 let max=Math.max(m.best,m.goal||0)*1.05
 reps.forEach((r,i)=>{
 let el=document.createElement('div');el.className='speed'+(m.limit&&m.loss[i]+1e-8>=m.limit?' hot':'')
 el.innerHTML='<b>'+(i+1)+'</b><div><i style="width:'+100*r.mean/max+'%"></i>'+(m.goal?'<em style="left:'+100*m.goal/max+'%"></em>':'')+'</div><b>'+fmt(r.mean)+'</b><span>'+m.loss[i].toFixed(1).replace('.',',')+' %</span>'
 $('bars').append(el)
 })
 $('summary').textContent=(m.goal?m.hit+' de '+m.n+' alcanzaron '+fmt(m.goal)+' m/s. ':'')+(m.limit?(m.first?'Límite del '+m.limit+' % alcanzado en la repetición '+m.first+'.':'No alcanzaste el límite del '+m.limit+' %.'):'')
}
function exportData(){
 let m=metrics(reps,configValues())
 return ['Ejercicio;Angulo;Carga_kg;Diametro_cm;Rep;Media_m_s;Perdida_pct;Delta_objetivo_m_s;Potencia_gravedad_W;Pico_m_s;Recorrido_cm;Duracion_s;Inicio_s;Objetivo_m_s;Limite_pct;Primera_rep_limite;Media_serie_m_s;Volumen_kg;1RM_real_kg;Intensidad_pct;RPE;Estado',...reps.map((r,i)=>[lift,viewName(),m.kg,Number($('diam').value),i+1,fmt(r.mean),...extra(m,i),fmt(r.peak),fmt(r.dist*100),fmt(r.duration),fmt(r.t),m.goal,m.limit,m.first,fmt(m.mean),m.volume||null,m.rm,m.intensity?fmt(m.intensity):null,m.rpe,example?'Simulado':warning?'Parcial':'Completo'].map(x=>x==null||x==='—'?'':String(x).replace('.',',')).join(';'))]
}
loadProfile()
/* Inicialización de sesiones al arranque: corre la migración legacy una vez y
   queda disponible para el historial. Sin IDB o sin sesiones, es inocuo. */
if (self.BARRA_SESSIONS && self.BARRA_IDB) {
  BARRA_IDB.open()
    .then(adapter => BARRA_SESSIONS.initSessions(adapter, typeof localStorage !== 'undefined' ? localStorage : null))
    .catch(() => {});
}

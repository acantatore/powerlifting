/* Identificador explícito del algoritmo del analizador: cada set analizado
   hace snapshot de él (ver saveSet). Los sets de versiones anteriores a esta
   constante se representan como 'legacy-desconocida' — nunca null — para que
   compareSessions pueda avisar de mezcla de algoritmos en vez de ignorarlos. */
if(!self.BARRA_ALGO_VERSION)self.BARRA_ALGO_VERSION='analyzer-1'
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
 /* Si persist falla (p. ej. cuota agotada) se deshace el append in-memory:
    el perfil no debe conservar una entrada que no quedó en el storage. */
 const before=entries.length
 entries.push({...e,date:new Date().toLocaleDateString('es-AR')})
 let ok=persist()
 if(!ok){entries.length=before;profile();return false}
 profile();return true
}
$('add').onclick=()=>{
 if(!num('mass')||!num('speed')){$('notice').textContent='Completá la carga y la velocidad media con valores válidos.';return}
 $('notice').textContent='';save({kg:num('mass'),best:num('speed')});$('mass').value=$('speed').value=''
}
let reviewSeq = 0;
/* Hash corto y estable (djb2) para la identidad determinista de revisión. */
function hashStr(s){let h=5381;for(let i=0;i<s.length;i++)h=((h<<5)+h+s.charCodeAt(i))>>>0;return h.toString(36)}
let saveBusy=false, lastSnap=null, pendingQueue=[];
/* Registro durable de la operación pendiente: su identidad (revId) y sus
   destinos capturados (perfil, sesión, bloque, lift, vista) se persisten
   ANTES de escribir, así un reinicio puede recuperarla o revertirla en vez de
   duplicar la contribución. Vive fuera del namespace barra.2.* para no
   confundirse con un perfil al barrer localStorage. */
/* CLAVADO POR ID DE REVISIÓN: cada operación pendiente vive en su propia clave
   (barra.pending.op.<revId>), así una segunda guardada NO destruye el único
   registro durable de la primera. persistPendingOp VERIFICA la escritura
   leyéndola de vuelta (un snapshot rechazado por cuota no deja journal faltante
   porque se avisa antes de tocar el perfil); readPendingOps recupera TODOS los
   registros; clearPendingOp borra sólo el id commiteado. */
const PENDING_PREFIX='barra.pending.op.'
const PENDING_LEGACY='barra.pending.op' /* clave única de versiones anteriores */
function persistPendingOp(snap){
 const k=PENDING_PREFIX+snap.id
 try{
  const v=JSON.stringify(snap)
  localStorage.setItem(k,v)
  /* Verificá: si el storage rechazó o truncó la escritura, no hay journal. */
  if(localStorage.getItem(k)!==v)throw new Error('verificación pendiente')
  return true
 }catch(e){return false}
}
function readPendingOps(){
 const out=[]
 for(let i=0;i<localStorage.length;i++){
  const k=localStorage.key(i)
  if(!k||k.indexOf(PENDING_PREFIX)!==0)continue
  try{const s=JSON.parse(localStorage.getItem(k));if(s&&s.id)out.push(s)}catch{}
 }
 /* Legado: la clave única de una sola operación, si aún existe. */
 try{const s=JSON.parse(localStorage.getItem(PENDING_LEGACY));if(s&&s.id)out.push(s)}catch{}
 return out
}
function clearPendingOp(id){
 try{localStorage.removeItem(PENDING_PREFIX+id)}catch{}
 /* Limpiá también el legado si coincide con este id. */
 try{const s=JSON.parse(localStorage.getItem(PENDING_LEGACY));if(s&&s.id===id)localStorage.removeItem(PENDING_LEGACY)}catch{}
}
/* Contribución de perfil vinculada durablemente a la revisión por revId: se
   agrega exactamente UNA vez y EN EL PERFIL CAPTURADO (snap.profileKey), no
   en el seleccionada actualmente: un reintento no puede contaminar el perfil
   de otro lift. Un revId ya presente se saltea (idempotente entre reintentos). */
function ensureProfileContribution(snap){
 const pk=snap.profileKey||key()
 let d
 try{d=JSON.parse(localStorage.getItem(pk))||{}}catch{d={}}
 if(!Array.isArray(d.entries))d.entries=[]
 if(d.entries.some(x=>x.revId===snap.id))return true
 d.entries.push({kg:snap.loadKg,best:snap.bestMeanMs,n:snap.n,loss:snap.lossPct,rpe:snap.rpe,revId:snap.id,date:new Date().toLocaleDateString('es-AR')})
 try{localStorage.setItem(pk,JSON.stringify(d))}catch{return false}
 if(pk===key()){entries=d.entries;profile()}
 return true
}
/* Revierte la contribución de perfil de una revisión no commiteada, en todos
   los perfiles barra.2.*: lo usa la recuperación de arranque. */
function revertProfileContribution(revId){
 eachProfile(d=>{
  const n=d.entries.length
  d.entries=d.entries.filter(e=>e.revId!==revId)
  return d.entries.length!==n
 })
}
$('saveSet').onclick=async()=>{
 let m=metrics(reps,configValues())
 if(!m.kg||!m.n||example||warning)return
 if(!$('rpe').reportValidity())return
 if(saveBusy)return /* lock in-flight: una única llamada por revisión */
 /* Snapshot inmutable ANTES de cualquier await: view serializable, reps y
    métricas congeladas; id estable por revisión (se reusa sólo en reintentos).
    Unidades de schema: startS/durationS en segundos, travelCm en cm. Se
    conserva la secuencia original all[] con marca de inclusión y las reps
    excluidas por separado. El destino de SESIÓN se captura ACÁ, antes de
    cualquier await, para que un reintento no cambie de destino; el bloque se
    resuelve por lift en cada guardado (ver persistReviewedSet). */
 const rep=r=>({meanMs:r.mean,peakMs:r.peak,startS:r.t,travelCm:r.dist*100,durationS:r.duration})
 const marked=all.map((r,i)=>Object.assign(rep(r),{seq:i+1,included:reps.includes(r)}))
 /* Reintento de la revisión pendiente sólo si es LA MISMA revisión: misma
    identidad estable y misma clave lift/vista capturada. Comparar sólo las
    reps serializadas confundiría reviews distintas de otros lifts con reps
    idénticas; un análisis nuevo se guarda independently. */
 if(lastSnap&&lastSnap.pending&&lastSnap.lift===lift&&lastSnap.view===viewName()&&JSON.stringify(lastSnap.all)===JSON.stringify(marked))return retryLastSet(lastSnap)
 const snap={
  /* Identidad EXPLÍCITA y determinista de revisión: lift+variación+carga+hash
     de las reps. La MISMA revisión (mismos campos) reusa el id (reintento
     sobrescribe); dos ejercicios distintos nunca lo comparten, así un box
     squat 165 no se guarda como sentadilla 190. Este id es a la vez revId del
     perfil, clave del journal pendiente e id del set, así todo queda alineado. */
  id:'rev-'+lift+'-'+(($('variation')&&$('variation').value)||(activeSession&&activeSession.variation)||'')+'-'+m.kg+'-'+hashStr(JSON.stringify(marked)),
  view:viewName(),
  loadKg:m.kg, rpe:m.rpe,
  bestMeanMs:m.best, n:m.n, lossPct:m.loss.at(-1),
  lift, variation:($('variation')&&$('variation').value)||(activeSession&&activeSession.variation)||null,
  profileKey:key(), /* destino de perfil capturado ANTES de escribir */
  calibDiameterCm:Number($('diam').value)||null,
  analysisStatus:example?'simulated':warning?'partial':'complete',
  algorithmVersion:(self.BARRA_ALGO_VERSION||'legacy-desconocida'),
  targetVelocityMs:num('goal'), lossLimitPct:num('limit'), ref1RM:num('rm'),
  sessionId:activeSession?activeSession.id:null,
  blockId:activeSession?(activeSession.blockId||null):null,
  all:marked,
  excluded:marked.filter(x=>!x.included),
  reps:marked.filter(x=>x.included),
  pending:true
 };
 lastSnap=snap
 saveBusy=true
 try{
  /* La operación pendiente se persiste y VERIFICA (clave propia por revId)
     ANTES de tocar el perfil: si el registro no quedó durable, la guardada se
     aborta sin contribuir al perfil y la revisión queda pendiente recuperable.
     Si el proceso muere a mitad, el arranque la encuentra y la recupera o la
     revierte (nunca queda media contribución ni journal faltante). */
  if(!persistPendingOp(snap))throw Object.assign(new Error('el registro pendiente no se pudo persistir'),{recoverable:true})
  /* Contribución de perfil exactamente UNA vez por revisión. Si persist
      falla se deshace el append y la revisión queda pendiente: no se marca
      saved ni se deshabilita hasta que los destinos elegidos commiteen. */
  if(!ensureProfileContribution(snap))throw Object.assign(new Error('el perfil no se pudo persistir'),{recoverable:true})
  await persistReviewedSet(snap)
  snap.pending=false
  pendingQueue=pendingQueue.filter(x=>x!==snap)
  clearPendingOp(snap.id) /* se limpia SÓLO el id commiteado */
  /* saved se marca SOLO tras el commit de la transacción de sesión. */
  if(window.BARRA_MARK_SAVED)window.BARRA_MARK_SAVED()
  $('saved').textContent='Serie guardada en '+snap.lift;$('saveSet').disabled=true
 }catch(e){
  snap.pending=true /* revisión pendiente recuperable: el botón reintenta */
  if(!pendingQueue.includes(snap))pendingQueue.push(snap)
  $('saved').textContent='La revisión quedó pendiente ('+(e&&e.message||'error')+'). Reintentá con Guardar serie.'
}finally{saveBusy=false}
}
/* Reintento manual de una revisión pendiente: misma identidad estable,
   mismo destino capturado y sin re-agregar la contribución de perfil. */
async function retryLastSet(snap){
 if(saveBusy)return false
 if(!snap||!snap.pending)return false
 saveBusy=true
 try{
  /* Re-persistimos y verificamos la operación con su identidad y destinos
     capturados (clave propia por revId): el reintento es recuperable incluso
     si el proceso muere de nuevo a mitad, y NO pisa el registro de otras
     operaciones pendientes. */
  if(!persistPendingOp(snap))throw Object.assign(new Error('el registro pendiente no se pudo persistir'),{recoverable:true})
  /* El reintento re-verifica la contribución de perfil: si el primer intento
     falló antes de persistirla (y quedó deshecha), acá se re-agrega; si ya
     estaba persistida, el revId presente la saltea. */
  if(!ensureProfileContribution(snap))throw Object.assign(new Error('el perfil no se pudo persistir'),{recoverable:true})
  await persistReviewedSet(snap)
  snap.pending=false
  pendingQueue=pendingQueue.filter(x=>x!==snap)
  clearPendingOp(snap.id) /* se limpia SÓLO el id commiteado */
  if(window.BARRA_MARK_SAVED)window.BARRA_MARK_SAVED()
  $('saved').textContent='Serie guardada en '+snap.lift;$('saveSet').disabled=true
  return true
 }catch(e){
  $('saved').textContent='La serie sigue pendiente ('+(e&&e.message||'error')+'). Reintentá con Guardar serie.'
  return false
 }finally{saveBusy=false}
}
/* El retry expone la operación pendiente durable: tras un reinicio la cola en
   memoria está vacía, así que se recupera del registro persistido (TODOS los
   registros claveados por revId, no sólo uno). */
window.BARRA_RETRY_LAST_SET=()=>{
 const p=pendingQueue[0]||readPendingOps()[0]
 return p?retryLastSet(p):Promise.resolve(false)
}
/* Persiste la serie revisada en el store de sesiones. El id es estable por
   revisión: los reintentos (mismo id) sobreescriben en vez de duplicar; se
   reintenta hasta 3 veces antes de fallar. El destino de SESIÓN se capturó en
   el snap y se valida ANTES de escribir (sesión existente y activa) para no
   dejar huérfanos; el BLOQUE se resuelve por sesión+lift+variación en CADA
   guardado (ver abajo). Sin sesión el guardado es sólo de perfil. */
async function persistReviewedSet(snap){
 if(!self.BARRA_SESSIONS||!self.BARRA_IDB)return true
 const adapter=await BARRA_IDB.open()
 let sessionId=snap.sessionId
 /* Camino de recuperación: si el destino capturado ya no existe (o no había
    sesión al capturar), el reintento re-apunta a la activa actual ANTES de
    escribir; si tampoco hay, el fallo se propaga como recuperable. */
 if((!sessionId||!(await adapter.get('sessions',sessionId)))&&activeSession){
  sessionId=activeSession.id;snap.sessionId=sessionId;snap.blockId=activeSession.blockId||null
 }
 if(!sessionId)return true /* sin sesión: guardado sólo de perfil, sin huérfanos */
 /* Validá el padre capturado ANTES de cualquier escritura. */
 const sess=await adapter.get('sessions',sessionId)
 if(!sess)throw Object.assign(new Error('la sesión '+sessionId+' ya no existe'),{recoverable:true})
 if(sess.status!=='active')throw Object.assign(new Error('la sesión '+sessionId+' no está activa'),{recoverable:true})
 /* El bloque se resuelve por sesión+lift+variación EN CADA guardado: el
    blockId capturado puede ser de otro lift (cambio de ejercicio dentro de la
    misma sesión) y el set debe colgar del bloque DE SU lift, no del primer
    bloque de la sesión. Bloques repetidos explícitos: si varios coinciden se
    elige uno de forma determinista (posición y, a igualdad, id) y ese mismo
    id queda persistido junto con el set. */
 const blocks=(await adapter.all('blocks')).filter(b=>b.sessionId===sessionId)
 const matches=blocks
  .filter(b=>b.lift===snap.lift&&(b.variation||null)===(snap.variation||null))
  .sort((a,b)=>(a.position||0)-(b.position||0)||String(a.id).localeCompare(String(b.id)))
 let blk=matches[0], createdBlock=null
 if(!blk){
  /* Sin reps incluidas no hay set que colgar: no crees un bloque vacío ni un
     huérfano. El guardado queda sólo de perfil (devolvé true sin escribir). */
  if(!snap.reps||!snap.reps.length)return true
  blk={id:BARRA_SESSIONS.newId('blk'),sessionId,lift:snap.lift,variation:snap.variation||null,position:blocks.length+1}
  await adapter.put('blocks',blk)
  createdBlock=blk
 }
 const blockId=blk.id
 snap.blockId=blockId /* el bloque elegido viaja con el set */
 let err
 for(let i=0;i<3;i++){
  try{
   const res=await BARRA_SESSIONS.saveReviewedSet(adapter,sessionId,{
    blockId,loadKg:snap.loadKg,view:snap.view,lift:snap.lift,variation:snap.variation,
    calibDiameterCm:snap.calibDiameterCm,analysisStatus:snap.analysisStatus,
    algorithmVersion:snap.algorithmVersion,targetVelocityMs:snap.targetVelocityMs,
    lossLimitPct:snap.lossLimitPct,ref1RM:snap.ref1RM,
    rpe:snap.rpe,bestMeanMs:snap.bestMeanMs,n:snap.n,lossPct:snap.lossPct
   },snap.all,snap.id) /* snap.all conserva reps excluidas con su flag */
   /* El helper puede devolver {ok:false,recoverable:true} (p. ej. la sesión
     se borró entre la validación y la tx): se propaga el fallo ANTES de
     marcar saved, y se deshace el bloque creado acá para no dejar huérfanos. */
   if(res&&res.ok===false){
    if(createdBlock){try{await adapter.remove('blocks',createdBlock.id)}catch(_){}}
    throw Object.assign(new Error(res.error||'grabación rechazada'),{recoverable:true})
   }
   return true /* recién ahora cuenta como guardada: la tx ya hizo commit */
  }catch(e){err=e}
 }
 /* Agotados los reintentos por excepción: deshacé también el bloque creado acá
    (antes sólo se limpiaba en la rama ok:false), así no queda un bloque huérfano
    vacío cuando ningún set llegó a commit. */
 if(createdBlock){try{await adapter.remove('blocks',createdBlock.id)}catch(_){}}
 throw err
}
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
  activeSession.blockId=block?block.id:null /* el bloque inicial (si lo hay) queda ligado */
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
  /* Resume sólo para un registro active; uno finished exige la acción
     explícita Reopen (transaccional), nunca se anuncia como reanudado. */
  const acts=s.status==='active'
   ?[['resume','Reanudar'],['restoreExcluded','Recuperar excluidas'],['edit','Editar'],['delete','Borrar'],['compare','Comparar']]
   :[['reopen','Reabrir'],['restoreExcluded','Recuperar excluidas'],['edit','Editar'],['delete','Borrar'],['compare','Comparar']]
  for(const [act,label] of acts){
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
/* El perfil se indexa por lift y un set de sesión puede ser de cualquiera:
   la reconciliación barre todos los perfiles barra.2.*. Cada entrada lleva el
   revId del set que la generó, así editar o borrar un set vinculado actualiza
   o quita su contribución de perfil (nunca queda una entrada fantasma). */
function eachProfile(fn){
 for(let i=0;i<localStorage.length;i++){
  const k=localStorage.key(i)
  if(!k||k.indexOf('barra.2.')!==0)continue
  let d
  try{d=JSON.parse(localStorage.getItem(k))}catch{continue}
  if(!d||!Array.isArray(d.entries))continue
  if(fn(d,k))localStorage.setItem(k,JSON.stringify(d))
 }
}
function reconcileProfileSet(setId,patch){
 let hitCurrent=false
 eachProfile((d,k)=>{
  let hit=false
  d.entries=d.entries.filter(e=>{
   if(e.revId!==setId)return true
   hit=true
   if(k===key())hitCurrent=true
   Object.assign(e,patch)
   return true
  })
  return hit
 })
 return hitCurrent
}
function reconcileProfileDelete(setIds){
 const kill=new Set(setIds)
 let hitCurrent=false
 eachProfile((d,k)=>{
  const n=d.entries.length
  d.entries=d.entries.filter(e=>{
   if(!(e.revId&&kill.has(e.revId)))return true
   if(k===key())hitCurrent=true
   return false
  })
  return d.entries.length!==n
 })
 return hitCurrent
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
   /* Resume sólo para un registro active: verificar el estado de ciclo de
      vida ANTES de commitear datos vinculados. Una sesión finished no se
      anuncia reanudada; exige la acción explícita Reopen (transaccional). */
   if(s.status!=='active'){
    $('sessionStatus').textContent='La sesión '+s.id+' está '+s.status+': usá Reabrir para reabrirla'
    return
   }
   activeSession=s
   const m=await sessionMetrics(adapter,s)
   activeSession.blockId=m.blocks.length?m.blocks[0].id:null
   $('sessionStatus').textContent='Sesión activa '+s.id+' (reanudada)'
  }else if(act==='reopen'){
   /* Reabrir enruta por la ruta de ciclo de vida transaccional:
      reopenSession cierra cualquier otra sesión activa y reabre ésta EN UNA
      sola tx (no en terminaciones separadas), respetando la invariante. */
   const res=await BARRA_SESSIONS.reopenSession(adapter,s.id)
   if(!res||res.ok===false)throw new Error((res&&res.error)||'reapertura rechazada')
   activeSession=res.session
   const m=await sessionMetrics(adapter,s)
   activeSession.blockId=m.blocks.length?m.blocks[0].id:null
   $('sessionStatus').textContent='Sesión '+s.id+' reabierta'
  }else if(act==='edit'){
   const m=await sessionMetrics(adapter,s)
   const last=m.sets[m.sets.length-1]
   if(!last){$('sessionStatus').textContent='La sesión '+s.id+' no tiene sets para editar';return}
   const v=prompt('Nueva carga (kg) para el set '+last.id,last.loadKg)
   if(v===null)return
   /* La carga debe ser un número finito positivo dentro del rango aceptado
      por el analizador (1–1500 kg, los mismos límites que los inputs). Se
      valida ANTES de tocar cualquier store: una entrada inválida preserva la
      carga previa y el export propio sigue siendo restaurable. */
   const kg=Number(v)
   if(!Number.isFinite(kg)||kg<1||kg>1500){
    $('sessionStatus').textContent='Carga inválida: ingresá un número entre 1 y 1500 kg. El set '+last.id+' quedó sin cambios'
    return
   }
   const res=await BARRA_SESSIONS.editSet(adapter,last.id,{loadKg:kg})
   if(!res||res.ok===false)throw new Error((res&&res.error)||'edición rechazada')
   /* Reconcilia el perfil: la entrada vinculada a este set sigue la carga. */
   if(reconcileProfileSet(last.id,{kg}))loadProfile()
  }else if(act==='delete'){
   if(!confirm('¿Borrar la sesión '+s.id+' con sus bloques, sets y reps?'))return
   /* Captura los sets ANTES del borrado para reconciliar el perfil después. */
   const m=await sessionMetrics(adapter,s)
   const setIds=m.sets.map(x=>x.id)
   await BARRA_SESSIONS.deleteSession(adapter,s.id)
   /* Reconcilia el perfil: quita las contribuciones de los sets borrados. */
   if(reconcileProfileDelete(setIds))loadProfile()
   if(activeSession&&activeSession.id===s.id)activeSession=null
   $('sessionStatus').textContent='Sesión '+s.id+' borrada'
  }else if(act==='restoreExcluded'){
   /* Recupera las reps excluidas de todos los sets de la sesión (issue #3). */
   const res=await BARRA_SESSIONS.restoreExcluded(adapter,s.id)
   if(!res||res.ok===false)throw new Error((res&&res.error)||'recuperación rechazada')
   /* Refrescá el perfil en memoria ANTES de aceptar ediciones: sin esto, el
      próximo refresh() re-escribe la fila vieja y revierte la recuperación. */
   loadProfile()
   $('sessionStatus').textContent='Sesión '+s.id+': '+res.restored+' reps excluidas reincorporadas'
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
/* Inicialización de sesiones: NO depende del orden de los <script> de
   index.html (sessions.js/idb.js pueden evaluarse después que vbt.js): espera
   su aparición con un sondeo acotado, awaited la migración legacy y restaura
   la sesión activa desde el store al arrancar, relinkándola con su bloque para
   que guardar tras una recarga no cree huérfanos. Sin IDB o sin sesiones, es
   inocuo. */
async function bootSessions(){
 let tries=0
 while(!(self.BARRA_SESSIONS&&self.BARRA_IDB)){
  if(tries++>100||typeof setTimeout!=='function')return /* los módulos nunca llegaron: inocuo */
  await new Promise(r=>setTimeout(r,50))
 }
 const adapter=await BARRA_IDB.open()
 await BARRA_SESSIONS.initSessions(adapter,typeof localStorage!=='undefined'?localStorage:null)
 /* Restaurá la sesión activa: si existe, se relinkea (con su bloque) para que
    el primer Guardar serie de la recarga no escriba contra un destino viejo. */
 const hist=await BARRA_SESSIONS.listHistory(adapter)
 const act=hist.find(s=>s.status==='active')
 if(act){
  activeSession=act
  const m=await sessionMetrics(adapter,act)
  activeSession.blockId=m.blocks.length?m.blocks[0].id:null
  if($('sessionStatus'))$('sessionStatus').textContent='Sesión activa '+act.id+' (restaurada)'
 }
 /* Recuperá o revertí TODAS las operaciones pendientes durables (claveadas por
    revId, no sólo la última): si el set ya commiteó en la sesión, limpiá SÓLO
    ese registro y conservá la contribución; si la tx de sesión abortó, deshacé
    la contribución de perfil de esa revisión, reconciliá la memoria y la UI
    ANTES de habilitar ediciones y restaurá la identidad en la cola de reintento
    (fuente de verdad única y transaccional: nunca quedan dos revIds para un
    mismo set ni una fila de perfil fantasma que el próximo refresh re-escribe). */
 for(const pend of readPendingOps()){
  let committed=false
  try{committed=!!(await adapter.get('sets',pend.id))}catch{}
  if(committed){clearPendingOp(pend.id);continue}
  revertProfileContribution(pend.id)
  /* Reconciliá la entrada en memoria y la UI ya: sin esto, el próximo refresh()
     (el input de kg llama persist) re-escribe la fila vieja y terminás con dos
     revIds de perfil para un mismo set almacenado. */
  const n=entries.length
  entries=entries.filter(e=>e.revId!==pend.id)
  if(entries.length!==n)profile()
  /* Restaurá la identidad pendiente en el camino normal de reintento: la cola en
     memoria y lastSnap reconocen LA MISMA revisión al re-guardar, sin llamar al
     helper global BARRA_RETRY_LAST_SET. */
  if(!pendingQueue.includes(pend))pendingQueue.push(pend)
  if(!lastSnap)lastSnap=pend
 }
}
bootSessions().catch(()=>{})

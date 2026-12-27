const ui=globalThis.BARRA_I18N?.t??(value=>value)
// Keep only the latest status per element. Never run user notes through the catalog.
const messages=new Map()
function showStatus(element,label,detail=''){
 if(!element)return
 if(label&&element!==$('saved'))messages.set(element,{label,detail})
 else messages.delete(element)
 element.textContent=ui(label)+detail
}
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
 return {...c,best,peak,mean:mean/(rs.length||1),loss,hit,first,n:rs.length,volume:c.kg?c.kg*rs.length:null,intensity:c.kg&&c.rm?100*c.kg/c.rm:null}
}
function model(data,v){
 let map=new Map()
 for(let {kg,best} of data)if(Number.isFinite(best)&&best>0)map.set(kg,Math.max(best,map.get(kg)||0))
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
const targetIds=['goal','limit','rm','mvt']
const targetLift=$('targetLift')
const activeProfile=()=>lift+(rearView?'.rear':'')
// Targets belong to a lift. Recorded measurements still belong to a camera angle.
let editingLift=null
const editorLift=()=>editingLift||lift
const key=(id=editorLift()===lift?activeProfile():editorLift())=>'barra.2.'+id
function readProfile(id){
 try{return JSON.parse(localStorage.getItem(id))||{}}catch{return {}}
}
function readTargets(exercise){
 const primary=readProfile(key(exercise))
 // Use legacy rear values only to fill gaps. After the first edit a blank is intentional.
 const legacy=exercise==='Sentadilla'&&!primary.sharedTargets?readProfile(key('Sentadilla.rear')):{}
 return Object.fromEntries(targetIds.map(id=>{
  const value=primary[id]??legacy[id]
  return [id,Number.isFinite(value)?value:null]
 }))
}
const targetValues=()=>Object.fromEntries(targetIds.map(id=>[id,num(id)]))
function configValues(){
 const targets=editorLift()===lift?targetValues():readTargets(lift)
 return {...targets,kg:num('kg'),rpe:num('rpe')}
}
let entries=[]
function persist(id=key(),changes={entries}){
 try{
  const existing=JSON.parse(localStorage.getItem(id))||{entries:[]}
  localStorage.setItem(id,JSON.stringify({...existing,...changes}))
  showStatus($('targetError'),'')
  return true
 }catch{
  if(targetLift)showStatus($('targetError'),'No se pudieron guardar los objetivos en este dispositivo.')
  else showStatus($('notice'),'No hay almacenamiento local disponible. Descargá el CSV antes de salir.')
  return false
 }
}
function loadTargetEditor(){
 const targets=readTargets(editorLift())
 if(targetLift)targetLift.value=editorLift()
 entries=readProfile(key()).entries||[]
 for(const id of targetIds)$(id).value=targets[id]??''
 $('mass').value=$('speed').value=''
 showStatus($('targetError'),'')
 profile()
}
if(targetLift)targetLift.onchange=()=>{
 editingLift=targetLift.value
 loadTargetEditor()
}
function resetTargetEditor(){
 if(!editingLift)return
 editingLift=null
 loadTargetEditor()
}
function loadProfile(){
 loadTargetEditor()
 $('saved').textContent=''
 if($('blockChoice'))renderBlockChoices()
}
function profile(){
 let {goal,limit,mvt}=targetValues()
 const context=ui(editorLift())
 $('badge').textContent=$('settings')?context:context+' · '+(goal?fmt(goal)+' m/s':ui('Sin objetivo'))+' · '+(limit?measureText(limit)+ui(' % de pérdida'):ui('Sin límite'))
 for(const b of $('targets').children){
  b.classList.toggle('sel',+b.value===goal)
  b.setAttribute('aria-pressed',String(+b.value===goal))
  b.setAttribute('aria-label',ui('Usar')+' '+fmt(+b.value)+' m/s')
 }
 let fit=model(entries,mvt)
 let result=fit.n===2?ui('Falta una carga distinta para calcular tu perfil.'):fit.n<3?ui('Faltan ')+(3-fit.n)+ui(' cargas distintas para calcular tu perfil.'):fit.invalid?ui('La velocidad no disminuye con la carga. Revisá los registros.'):
 ui('Ajuste R² ')+fmt(fit.r2)+' · '+fit.n+ui(' cargas · ')+fmt(fit.slope*10)+ui(' m/s por cada 10 kg adicionales.')+
 (fit.estimate?ui(' <strong>1RM estimado ≈ ')+Math.round(fit.estimate)+' kg</strong>':!mvt?ui(' Ingresá tu velocidad personal a 1RM para estimarlo.'):ui(' Estimación omitida. Se exige R² ≥ 0,80, un rango de al menos 15 % de la carga mayor y una estimación entre 100 % y 150 % de esa carga.'))
 $('fit').innerHTML=result
 $('history').replaceChildren()
 entries.forEach((e,i)=>{
 let div=document.createElement('div');div.className='row wrap'
 div.textContent=(e.date?(globalThis.BARRA_I18N?.profileDate(e.date)??e.date)+' · ':'')+measureText(e.kg)+' kg · '+fmt(e.best)+' m/s'+(e.n?' · '+e.n+ui(' rep. · pérdida ')+fmt(e.loss)+' %':'')+(e.rpe?' · RPE '+measureText(e.rpe):'')
 let b=document.createElement('button');b.textContent=ui('Quitar')
 b.onclick=async()=>{
  const pk=key()
  b.disabled=true
  try{
   // Las series de sesión se conservan aunque salgan del perfil.
   if(e.revId&&self.BARRA_IDB&&self.BARRA_SESSIONS){
    const adapter=await BARRA_IDB.open()
    if(await adapter.get('sets',e.revId)){
     checked(await BARRA_SESSIONS.editSet(adapter,e.revId,{includeInProfile:false}))
     reconcileProfileDelete([e.revId])
     if(pk===key())loadProfile()
     await refreshSessionUI(adapter)
     return
    }
   }
   if(pk!==key()||entries[i]!==e)return
   entries.splice(i,1)
   if(!persist())entries.splice(i,0,e)
   profile();$('saved').textContent=''
  }catch(err){showStatus($('notice'),'No se pudo quitar la serie. ',err.message)}
  finally{b.disabled=false}
 }
 div.append(b);$('history').prepend(div)
 })
}
for(let v of [.32,.42,.51,.59]){
 let b=document.createElement('button');b.textContent=fmt(v)+' m/s';b.value=v
 b.onclick=()=>{$('goal').value=v;refresh()};$('targets').append(b)
}
function refresh(){
 const d=readProfile(key())
 if(Array.isArray(d.entries))entries=d.entries
 const targets=targetValues()
 if(editorLift()==='Sentadilla')targets.sharedTargets=true
 persist(key(editorLift()),targets)
 profile()
 // The full app redraws once when Settings closes, including edits to the active lift.
 if(points.length&&!busy&&(!targetLift||$('settings').hidden))render()
}
for(const id of targetIds)$(id).oninput=refresh
$('kg').oninput=()=>{if(points.length&&!busy)render()}
$('edit').onclick=()=>{
 if($('settings')?.hidden)$('openSettings').click()
 $('config').open=true
 $('config').scrollIntoView({block:'nearest'})
 $('config').querySelector('summary').focus({preventScroll:true})
}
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
 if(!num('mass')||!num('speed')){showStatus($('notice'),'Completá la carga y la velocidad media con valores válidos.');return}
 showStatus($('notice'),'');save({kg:num('mass'),best:num('speed')});$('mass').value=$('speed').value=''
}
let reviewSeq=0
/* Each calculate() produces a fresh all[]; identity belongs to that analysis,
   not its numeric measurements, session, or configuration. */
let saveBusy=false,lastSnap=null,reviewSource=null,pendingQueue=[]
window.BARRA_REVIEW_LOCKED=()=>reviewSource===all&&!!lastSnap
function newReviewId(){
 return 'rev-'+(self.crypto&&typeof self.crypto.randomUUID==='function'
  ? self.crypto.randomUUID()
  : Date.now().toString(36)+'-'+(++reviewSeq).toString(36)+'-'+Math.random().toString(36).slice(2))
}
function pendingReviews(){
 return [...new Map([...readPendingOps(),...pendingQueue].filter(x=>x.pending).map(x=>[x.id,x])).values()]
}
function renderPendingReviews(){
 const list=$('pendingReviews')
 if(!list)return /* embed no trae historial standalone */
 const pending=pendingReviews()
 list.replaceChildren()
 list.hidden=!pending.length
 for(const snap of pending){
  const row=document.createElement('div');row.className='row wrap'
  const label=document.createElement('span')
  label.textContent=ui(snap.lift)+(snap.variation?' · '+ui(snap.variation):'')+' · '+measureText(snap.loadKg)+' kg · '+snap.n+' reps · '+(snap.sessionId||ui('Perfil de velocidad'))
  const button=document.createElement('button');button.textContent=ui('Reintentar');button.dataset.pendingId=snap.id
  button.onclick=()=>retryLastSet(snap)
  row.append(label,button);list.append(row)
 }
}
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
  if(localStorage.getItem(k)!==v)throw new Error(ui('verificación pendiente'))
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
/* Un reanálisis conserva la identidad de la serie. Su operación de guardado
   tiene otro id, que se usa sólo para reintentos y recuperación. */
function ensureProfileContribution(snap){
 if(snap.includeInProfile===false)return true
 const pk=snap.profileKey||key(activeProfile())
 const revId=snap.replaceSetId||snap.id
 let d
 try{d=JSON.parse(localStorage.getItem(pk))||{}}catch{return false}
 if(!Array.isArray(d.entries))d.entries=[]
 const existing=d.entries.find(x=>x.revId===revId)
 if(existing&&!snap.replaceSetId)return true
 const values={kg:snap.loadKg,best:snap.bestMeanMs,n:snap.n,loss:snap.lossPct,rpe:snap.rpe,revId}
 if(existing)Object.assign(existing,values)
 else d.entries.push({...values,date:snap.trainingDate||new Date().toLocaleDateString('es-AR')})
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
// El embed no monta el selector. Un vínculo permanece en memoria sólo en la app.
function usingHevy(){return typeof linkedSet!=='undefined'&&linkedSet!=null}
$('saveSet').onclick=async()=>{
 if(usingHevy())return
 let m=metrics(reps,configValues())
 if(!m.kg||!m.n||example||warning)return
 if(!$('rpe').reportValidity())return
 if(_ns&&!sessionsReady){$('saved').textContent=ui('Esperá a que se carguen las sesiones.');return}
 if(saveBusy)return /* lock in-flight: una única llamada por revisión */
 /* Snapshot inmutable ANTES de cualquier await: view serializable, reps y
    métricas congeladas; id estable por revisión (se reusa sólo en reintentos).
    Unidades de schema: startS/durationS en segundos, travelCm en cm. Se
    conserva la secuencia original all[] con marca de inclusión y las reps
    excluidas por separado. El destino de SESIÓN se captura ACÁ, antes de
    cualquier await, para que un reintento no cambie de destino; el bloque se
    resuelve por lift en cada guardado (ver persistReviewedSet). */
 const session=$('setDestination')?.value==='profile'?null:activeSession
 function rep(r){
  const data={meanMs:r.mean,peakMs:r.peak,startS:r.t,travelCm:r.dist*100,durationS:r.duration}
  if(session && window.BARRA_INSIGHTS?.enabled){
   const path=window.BARRA_GHOST.pathFor(r,points,scale)
   if(path)data.pathCm=path
  }
  return data
 }
 // Los candidatos sin confirmar no son exclusiones recuperables. Conservar
 // la numeración original aun si un tramo no llega al historial ni al CSV.
 const marked=all.flatMap((r,i)=>r.reason?[]:[{...rep(r),seq:i+1,included:reps.includes(r)}])
 if(reviewSource===all&&lastSnap){
  if(lastSnap.pending){
   $('saved').textContent=ui('Esta serie está pendiente. Usá Reintentar en la lista de guardados pendientes.')
   renderPendingReviews()
  }
  return
 }
 const choice=session&&$('blockChoice')?.value
 const replaceSetId=choice&&choice.startsWith('replace:')?choice.slice(8):null
 if(replaceSetId&&!confirm(ui('¿Reemplazar las mediciones de la serie elegida? Se conservará su lugar en el bloque y su vínculo con el perfil.')))return
 reviewSource=all
 const snap={
  id:newReviewId(),
  view:viewName(),
  loadKg:m.kg, rpe:m.rpe,
  bestMeanMs:m.best, n:m.n, lossPct:m.loss.at(-1),
  lift, variation:($('variation')&&$('variation').value)||(activeSession&&activeSession.variation)||null,
  profileKey:key(activeProfile()), /* destino de perfil capturado ANTES de escribir */
  calibDiameterCm:Number($('diam').value)||null,
  analysisStatus:example?'simulated':warning?'partial':'complete',
  algorithmVersion:(lift==='Banca'?'bench-4':lift==='Peso muerto'?'deadlift-2':(self.BARRA_ALGO_VERSION||'legacy-desconocida'))+
   (typeof analysisSource==='string'&&analysisSource&&analysisSource!=='video'?'-'+analysisSource:''),
  targetVelocityMs:m.goal, lossLimitPct:m.limit, ref1RM:m.rm,
  sessionId:session?.id||null,blockId:session?.blockId||null,
  trainingDate:session?.localDate?new Date(session.localDate+'T12:00').toLocaleDateString('es-AR'):null,
  newBlock:choice==='new',replaceSetId,
  includeInProfile:!session||$('setDestination')?.value!=='session',
  notes:session?$('setNotes')?.value.trim()||null:null,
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
  if(!persistPendingOp(snap))throw Object.assign(new Error(ui('el registro pendiente no se pudo persistir')),{recoverable:true})
  /* Primero confirma IndexedDB; después publica la contribución. Si el
     perfil falla, el journal conserva el mismo ID para reintentar. */
  const adapter=await persistReviewedSet(snap)
  if(!ensureProfileContribution(snap))throw Object.assign(new Error(ui('el perfil no se pudo persistir')),{recoverable:true})
  snap.pending=false
  pendingQueue=pendingQueue.filter(x=>x.id!==snap.id)
  clearPendingOp(snap.id)
  await refreshAfterSave(adapter,snap)
  /* saved se marca SOLO tras el commit de la transacción de sesión. */
  if(reviewSource===all&&lastSnap.id===snap.id){
   if(window.BARRA_MARK_SAVED)window.BARRA_MARK_SAVED()
   $('saved').textContent=ui('Serie guardada en ')+ui(snap.lift);$('saveSet').disabled=true
  }else if($('sessionStatus'))showStatus($('sessionStatus'),'Serie guardada: ',ui(snap.lift)+' · '+measureText(snap.loadKg)+' kg')
 }catch(e){
  snap.pending=true /* revisión pendiente recuperable: el botón reintenta */
  if(!pendingQueue.includes(snap))pendingQueue.push(snap)
  $('saved').textContent=ui('La revisión quedó pendiente (')+(e&&e.message||'error')+ui('). Usá Reintentar.')
}finally{saveBusy=false;renderPendingReviews()}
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
  if(!persistPendingOp(snap))throw Object.assign(new Error(ui('el registro pendiente no se pudo persistir')),{recoverable:true})
  /* Reintenta el destino de sesión y publica el perfil sólo tras el commit. */
  const adapter=await persistReviewedSet(snap)
  if(!ensureProfileContribution(snap))throw Object.assign(new Error(ui('el perfil no se pudo persistir')),{recoverable:true})
  snap.pending=false
  pendingQueue=pendingQueue.filter(x=>x.id!==snap.id)
  clearPendingOp(snap.id)
  await refreshAfterSave(adapter,snap)
  if(lastSnap&&lastSnap.id===snap.id&&reviewSource===all){
   lastSnap.pending=false
   if(window.BARRA_MARK_SAVED)window.BARRA_MARK_SAVED()
   $('saved').textContent=ui('Serie guardada en ')+ui(snap.lift);$('saveSet').disabled=true
  }else if($('sessionStatus'))showStatus($('sessionStatus'),'Guardado pendiente recuperado: ',ui(snap.lift)+' · '+measureText(snap.loadKg)+' kg')
  return true
 }catch(e){
  const status=(lastSnap&&lastSnap.id===snap.id&&reviewSource===all)?$('saved'):($('sessionStatus')||$('saved'))
  showStatus(status,'La serie sigue pendiente (',(e&&e.message||'error')+ui('). Usá Reintentar.'))
  return false
 }finally{saveBusy=false;renderPendingReviews()}
}
/* El retry expone la operación pendiente durable: tras un reinicio la cola en
   memoria está vacía, así que se recupera del registro persistido (TODOS los
   registros claveados por revId, no sólo uno). */
window.BARRA_RETRY_LAST_SET=id=>{
 const pending=pendingReviews()
 const p=id?pending.find(s=>s.id===id):pending.length===1?pending[0]:null
 return p?retryLastSet(p):Promise.resolve(false)
}
/* Persiste la serie revisada en el store de sesiones. El id es estable por
   revisión: los reintentos (mismo id) sobreescriben en vez de duplicar; se
   reintenta hasta 3 veces antes de fallar. El destino de SESIÓN se capturó en
   el snap y se valida ANTES de escribir (sesión existente y activa) para no
   dejar huérfanos; el BLOQUE se resuelve por sesión+lift+variación en CADA
   guardado (ver abajo). Sin sesión el guardado es sólo de perfil. */
async function persistReviewedSet(snap){
 const sessionId=snap.sessionId
 if(!sessionId)return null
 if(!self.BARRA_SESSIONS||!self.BARRA_IDB)throw new Error(ui('No se pudo abrir el historial'))
 const adapter=await BARRA_IDB.open()
 let err
 for(let i=0;i<3;i++){
  try{
   const res=await BARRA_SESSIONS.saveReviewedSet(adapter,sessionId,{
    blockId:null,resolveBlock:true,loadKg:snap.loadKg,view:snap.view,lift:snap.lift,variation:snap.variation,
    calibDiameterCm:snap.calibDiameterCm,analysisStatus:snap.analysisStatus,
    algorithmVersion:snap.algorithmVersion,targetVelocityMs:snap.targetVelocityMs,
    lossLimitPct:snap.lossLimitPct,ref1RM:snap.ref1RM,includeInProfile:snap.includeInProfile!==false,
    newBlock:snap.newBlock,replaceSetId:snap.replaceSetId,notes:snap.notes,
    rpe:snap.rpe,bestMeanMs:snap.bestMeanMs,n:snap.n,lossPct:snap.lossPct
   },snap.all,snap.id)
   if(!res||res.ok===false)throw Object.assign(new Error((res&&res.error)||ui('grabación rechazada')),{recoverable:true})
   for(const k of ['blockId','loadKg','bestMeanMs','n','lossPct','rpe','includeInProfile'])if(k in res.set)snap[k]=res.set[k]
   return adapter
  }catch(e){err=e}
 }
 throw err
}

let activeSession=null,activeSets=[],sessionsReady=false,sessionBusy=false
let historyVisible=false,historyVersion=0,activeVersion=0
const _ns=$('newSession'),_fs=$('finishSession'),_hs=$('histSessions'),_sh=$('sessionHistory')
function checked(result){
 if(!result||result.ok===false)throw new Error(result?.error||ui('No se pudo guardar el cambio.'))
 return result
}
function sessionError(e){
 if($('sessionStatus'))showStatus($('sessionStatus'),'No se pudo completar la acción. ',(e?.message||ui('Revisá el almacenamiento del navegador.')))
}
function node(tag,text,cls){
 const el=document.createElement(tag)
 if(text!=null)el.textContent=text
 if(cls)el.className=cls
 return el
}
function choices(el,options,value){
 el.replaceChildren()
 for(const [v,label] of options){
  const o=node('option',label)
  o.value=v
  el.append(o)
 }
 el.value=options.some(([v])=>v===value)?value:options[0][0]
}
function dialogResult(dialog){
 if(document.querySelector('dialog[open]'))return Promise.resolve('cancel')
 dialog.returnValue='cancel'
 return new Promise(resolve=>{
  dialog.onclose=()=>resolve(dialog.returnValue)
  dialog.showModal()
 })
}
function sessionTitle(s){
 return s.title||ui('Entrenamiento')
}
function sessionLabel(s){
 const start=new Date(s.startedAt)
 if(!Number.isFinite(+start))return sessionTitle(s)
 const date=globalThis.BARRA_I18N?.displayDate(start,s.timeZone||undefined)??start.toLocaleString('es-AR')
 return sessionTitle(s)+' · '+date
}
function elapsed(s){
 const end=s.finishedAt?Date.parse(s.finishedAt):Date.now()
 const seconds=Math.max(0,Math.floor((end-Date.parse(s.startedAt))/1000))
 if(!Number.isFinite(seconds))return '—'
 const days=Math.floor(seconds/86400)
 return (days?days+' d · ':'')+[Math.floor(seconds/3600)%24,Math.floor(seconds/60)%60,seconds%60].map(x=>String(x).padStart(2,'0')).join(':')
}
function tickSession(){
 if(activeSession)$('sessionClock').textContent=elapsed(activeSession)+' · '+activeSets.length+(activeSets.length===1?ui(' serie'):ui(' series'))
}
if(_ns&&typeof setInterval==='function')setInterval(tickSession,1000)

/* El destino se decide antes de guardar. Reemplazar es una acción explícita,
   acotada a series de la misma sesión, técnica y vista. */
function renderBlockChoices(){
 const select=$('blockChoice')
 if(!select)return
 const inSession=!!activeSession&&$('setDestination').value!=='profile'
 $('setVariation').hidden=!inSession && (example || usingHevy() || !window.BARRA_INSIGHTS?.enabled)
 for(const id of ['setNoteLabel','setBlock'])$(id).hidden=!inSession
 const options=[['',ui('Agregar serie')],['new',ui('Iniciar otro bloque')]]
 const variation=$('variation').value||null
 for(const set of activeSets){
  if(set.analysisStatus==='legacy'||set.lift!==lift||(set.variation||null)!==variation||set.view!==viewName())continue
  options.push(['replace:'+set.id,ui('Reemplazar · bloque ')+set.blockPosition+ui(', serie ')+set.position+' · '+measureText(set.loadKg)+' kg'])
 }
 choices(select,options,select.value)
}
function displayActive(s,sets){
 const changed=activeSession?.id!==s?.id
 activeSession=s||null
 activeSets=sets
 if(!_ns)return
 $('activeWorkout').hidden=_fs.hidden=!s
 if(s){
  $('sessionName').textContent=sessionLabel(s)
  tickSession()
 }
 const dest=$('setDestination')
 const options=s?[['both',ui('Sesión y perfil')],['session',ui('Solo sesión')]]:[]
 options.push(['profile',ui('Solo perfil')])
 choices(dest,options,changed?null:dest.value)
 if(changed)$('blockChoice').value=''
 $('startFromResults').hidden=!!s
 renderBlockChoices()
}
if(_ns){
 $('setDestination').onchange=renderBlockChoices
 $('variation').onchange=()=>{
  renderBlockChoices()
  window.BARRA_INSIGHTS?.refreshGhost()
 }
 $('v')?.addEventListener?.('loadstart',()=>{
  $('setNotes').value=''
  $('blockChoice').value=''
 })
}
const byPosition=(a,b)=>(a.position||0)-(b.position||0)
function orderedSets(blocks,sets,s){
 const byId=new Map(blocks.filter(b=>b.sessionId===s.id).map(b=>[b.id,b]))
 return sets.filter(x=>byId.has(x.blockId)||x.sessionId===s.id).map(x=>{
  const b=byId.get(x.blockId)
  return {...x,lift:b?.lift||x.lift||s.lift,variation:b?.variation||x.variation||null,blockPosition:b?.position||0}
 }).sort((a,b)=>a.blockPosition-b.blockPosition||byPosition(a,b))
}
async function refreshSessionUI(adapter){
 const version=++activeVersion
 const sessions=await BARRA_SESSIONS.listHistory(adapter)
 const s=sessions.find(x=>x.status==='active')
 const [blocks,sets]=s?await Promise.all([adapter.all('blocks'),adapter.all('sets')]):[[],[]]
 if(version!==activeVersion)return
 displayActive(s,s?orderedSets(blocks,sets,s):[])
 window.BARRA_INSIGHTS?.refreshGhost()
 if(historyVisible)await renderHistory(adapter)
}
async function refreshAfterSave(adapter,snap){
 if(!adapter)return
 // Un error al actualizar la vista no vuelve a encolar un guardado confirmado.
 try{
  if(lastSnap?.id===snap.id&&reviewSource===all){
   $('setNotes').value=''
   $('blockChoice').value=''
  }
  await refreshSessionUI(adapter)
 }catch(e){sessionError(e)}
}
async function sessionFields(editing){
 const dialog=$('sessionDialog')
 if(!dialog?.showModal){
  if(activeSession&&!editing&&confirm(ui('¿Reanudar la sesión activa?')))return {resume:true}
  return {}
 }
 const current=activeSession&&!editing
 $('sessionHeading').textContent=editing?ui('Editar sesión'):ui('Nueva sesión')
 $('sessionTitle').value=editing?.title||''
 $('sessionNotes').value=editing?.notes||''
 const now=new Date()
 $('sessionStartLabel').hidden=$('sessionStart').disabled=!!editing
 $('sessionStart').value=new Date(+now-now.getTimezoneOffset()*60000).toISOString().slice(0,19)
 $('activePrompt').hidden=$('btnResume').hidden=!current
 if(current)$('activePrompt').textContent=ui('En curso · ')+sessionLabel(activeSession)+ui('. Si empezás otra sesión, esta termina ahora.')
 $('btnNewSession').textContent=editing?ui('Guardar cambios'):current?ui('Terminar y empezar otra'):ui('Empezar sesión')
 const result=await dialogResult(dialog)
 if(result==='resume')return {resume:true}
 if(result!=='save')return null
 const fields={title:$('sessionTitle').value.trim()||null,notes:$('sessionNotes').value.trim()||null}
 if(!editing)fields.startedAt=$('sessionStart').value
 return fields
}
async function setFields(set){
 const dialog=$('setDialog')
 if(!dialog?.showModal){
  const value=prompt(ui('Nueva carga (kg)'),set.loadKg)
  if(value===null)return null
  const kg=Number(value)
  if(!Number.isFinite(kg)||kg<1||kg>1500)throw new Error(ui('Carga inválida. Ingresá entre 1 y 1500 kg.'))
  return {loadKg:kg}
 }
 $('editLoad').value=set.loadKg
 $('editRpe').value=set.rpe??''
 $('editNotes').value=set.notes||''
 if(await dialogResult(dialog)!=='save')return null
 return {loadKg:num('editLoad'),rpe:num('editRpe'),notes:$('editNotes').value.trim()||null}
}
async function sessionAction(action){
 if(sessionBusy||!sessionsReady||!self.BARRA_SESSIONS||!self.BARRA_IDB)return
 sessionBusy=_ns.disabled=_fs.disabled=true
 showStatus($('sessionStatus'),'')
 try{await action(await BARRA_IDB.open())}
 catch(e){sessionError(e)}
 finally{sessionBusy=_ns.disabled=_fs.disabled=false}
}
if(_ns)_ns.onclick=$('startFromResults').onclick=()=>sessionAction(async adapter=>{
 await refreshSessionUI(adapter)
 const fields=await sessionFields()
 if(!fields)return
 if(fields.resume){showStatus($('sessionStatus'),'Sesión reanudada.');return}
 const {session}=checked(await BARRA_SESSIONS.createSession(adapter,{lift,...fields}))
 displayActive(session,[])
 if(historyVisible)await renderHistory(adapter)
})
if(_fs)_fs.onclick=()=>sessionAction(async adapter=>{
 if(!activeSession)return
 checked(await BARRA_SESSIONS.finishSession(adapter,activeSession.id))
 displayActive(null,[])
 showStatus($('sessionStatus'),'Sesión terminada.')
 if(historyVisible)await renderHistory(adapter)
})

function sessionMetrics(doc,s){
 const blocks=doc.blocks.filter(b=>b.sessionId===s.id).sort(byPosition)
 const sets=orderedSets(blocks,doc.sets,s)
 const byId=new Map(sets.map(x=>[x.id,[]]))
 for(const r of doc.reps)byId.get(r.setId)?.push(r)
 const reps=Array.from(byId.values()).flat()
 let n=0
 for(const set of sets){
  set.reps=byId.get(set.id).sort((a,b)=>a.seq-b.seq)
  set.summary=BARRA_SESSIONS.summarizeSet(set,set.reps)
  n+=set.summary.includedReps
 }
 return {blocks,sets,reps,n,volume:BARRA_SESSIONS.sessionVolume(blocks,sets,reps)}
}
function actionButton(act,label,id,setId){
 const b=node('button',label)
 b.dataset.act=act;b.dataset.id=id
 if(setId)b.dataset.setId=setId
 return b
}
function setDetail(s,set,open){
 const detail=node('details')
 detail.dataset.key='set:'+set.id
 detail.open=open.has(detail.dataset.key)
 const sum=set.summary
 const legacy=set.analysisStatus==='legacy'
 const count=legacy&&set.n==null?'':(' × '+sum.includedReps)
 detail.append(node('summary',ui('Serie ')+(set.position??'—')+' · '+measureText(set.loadKg)+' kg'+count+' · '+(ui(set.view)||ui('Sin vista'))+' · '+fmt(sum.bestMeanMs)+' m/s'))
 const hit=set.reps.filter(r=>r.included!==false&&r.meanMs>=set.targetVelocityMs).length
 const target=set.targetVelocityMs?fmt(set.targetVelocityMs)+' m/s ('+hit+ui(' de ')+sum.includedReps+')':'—'
 detail.append(node('p',ui('Objetivo ')+target+ui(' · Límite ')+fmt(set.lossLimitPct)+' % · 1RM '+fmt(set.ref1RM)+' kg · RPE '+measureText(set.rpe)+ui(' · Mejor ')+fmt(sum.bestMeanMs)+ui(' m/s · Pérdida ')+fmt(sum.finalLossPct)+' %'))
 detail.append(node('small',legacy?ui('Solo resumen · ')+(set.note||ui('Sin fecha original')):ui('Disco ')+measureText(set.calibDiameterCm)+ui(' cm · Algoritmo ')+(set.algorithmVersion||ui('desconocido'))+(set.includeInProfile===false?ui(' · Fuera del perfil'):'')))
 if(set.notes)detail.append(node('p',set.notes,'sessionNotes'))
 const actions=node('div',null,'row wrap')
 actions.append(actionButton('edit',ui('Editar serie'),s.id,set.id),actionButton('deleteSet',ui('Borrar serie'),s.id,set.id))
 detail.append(actions)
 const rows=node('ol')
 for(const rep of set.reps){
  const row=node('li',null,'repRow')
  const excluded=rep.included===false
  const label=node('small','Rep '+rep.seq+(excluded?ui(' · Excluida'):'')+ui(' · Media ')+fmt(rep.meanMs)+ui(' m/s · Pico ')+fmt(rep.peakMs)+' m/s · '+fmt(rep.travelCm)+' cm · '+fmt(rep.durationS)+ui(' s · Inicio ')+fmt(rep.startS)+' s',excluded?'hot':'')
  const b=actionButton('toggleRep',excluded?ui('Incluir'):ui('Excluir'),s.id,set.id)
  b.dataset.repId=rep.id;b.dataset.include=String(excluded)
  row.append(label,b);rows.append(row)
 }
 detail.append(rows)
 return detail
}
function quantity(n,singular,plural=singular+'s'){
 return n+' '+(n===1?singular:plural)
}
function historyItem(s,m,open,first){
 const li=node('li',null,'box'),detail=node('details')
 detail.dataset.key='session:'+s.id
 detail.open=open?open.has(detail.dataset.key):first
 const active=s.status==='active'
 const summary=node('summary',sessionLabel(s)+(active?ui(' · En curso'):ui(' · Finalizada')))
 summary.append(node('small',quantity(m.blocks.length,ui('bloque'))+' · '+quantity(m.sets.length,ui('serie'))+' · '+quantity(m.n,'rep')+' · '+fmt(m.volume)+' kg','sessionTotals'))
 detail.append(summary,node('small',[s.timeZone,!active?elapsed(s):null,'#'+s.id.slice(-4)].filter(Boolean).join(' · ')))
 if(s.notes)detail.append(node('p',s.notes,'sessionNotes'))
 const actions=node('div',null,'row wrap')
 actions.append(active?actionButton('resume',ui('Reanudar'),s.id):actionButton('reopen',ui('Reabrir'),s.id),
  actionButton('editSession',ui('Editar sesión'),s.id),actionButton('compare',ui('Comparar'),s.id))
 if(m.reps.some(r=>r.included===false))actions.append(actionButton('restoreExcluded',ui('Recuperar excluidas'),s.id))
 actions.append(actionButton('delete',ui('Borrar sesión'),s.id))
 detail.append(actions)
 let prev
 for(const set of m.sets){
  if(prev!==set.blockId||!prev){
   detail.append(node('h3',ui('Bloque ')+(set.blockPosition||'—')+' · '+[set.lift,set.variation].map(ui).filter(Boolean).join(' · ')))
   prev=set.blockId
  }
  detail.append(setDetail(s,set,open||new Set()))
 }
 li.append(detail)
 return li
}
function legacyItem(legacy){
 const li=node('li',null,'box'),detail=node('details')
 detail.append(node('summary',ui('Sin asignar · ')+quantity(legacy.length,ui('resumen'),ui('resúmenes'))))
 detail.append(node('p',activeSession?ui('Podés asignarlos a la sesión activa. Se mantienen los resúmenes originales sin crear repeticiones.'):ui('Empezá o reabrí una sesión para asignarle estos resúmenes.')))
 for(const set of legacy){
  const row=node('div',null,'row wrap')
  const label=set.lift||set.legacyKey?.slice(8).replace(/\.rear$/,'')||ui('Ejercicio')
  row.append(node('small',[ui(label),ui(set.view),set.note,measureText(set.loadKg)+' kg',fmt(set.bestMeanMs)+' m/s',set.n!=null?quantity(set.n,'rep'):null,set.lossPct!=null?fmt(set.lossPct)+ui(' % de pérdida'):null,set.rpe?'RPE '+measureText(set.rpe):null].filter(Boolean).join(' · ')))
  if(activeSession){
   const variation=$('variation').cloneNode(true)
   variation.removeAttribute('id')
   variation.value=''
   variation.setAttribute('aria-label',ui('Variación para este resumen'))
   row.append(variation,actionButton('assign',ui('Asignar a la sesión activa'),activeSession.id,set.id))
  }
  detail.append(row)
 }
 li.append(detail)
 return li
}
async function renderHistory(adapter,keepComparison=false){
 if(!_sh)return
 const version=++historyVersion
 const filter={from:$('filterFrom').value,to:$('filterTo').value,lift:$('filterLift').value,variation:$('filterVariation').value}
 if(filter.from&&filter.to&&filter.from>filter.to)throw new Error(ui('La fecha inicial debe ser anterior o igual a la final.'))
 const [hist,doc]=await Promise.all([BARRA_SESSIONS.listHistory(adapter,filter),BARRA_SESSIONS.createStore(adapter).exportAll()])
 if(version!==historyVersion)return
 const unique=items=>[...new Set(items.filter(Boolean))].sort().map(x=>[x,ui(x)])
 choices($('filterLift'),[['',ui('Todos')],...unique(doc.blocks.map(b=>b.lift))],filter.lift)
 choices($('filterVariation'),[['',ui('Todas')],['__base__',ui('Sin variación')],...unique(doc.blocks.map(b=>b.variation))],filter.variation)
 const open=_sh.children.length?new Set([...(_sh.querySelectorAll?.('details[open]')||[])].map(d=>d.dataset.key)):null
 _sh.replaceChildren()
 if(!keepComparison){$('sessionCompare').hidden=true;renderComparison=null}
 if(!hist.length)_sh.append(node('li',doc.sessions.length?ui('No hay sesiones con esos filtros.'):ui('Todavía no hay sesiones.')))
 hist.forEach((s,i)=>_sh.append(historyItem(s,sessionMetrics(doc,s),open,i===0)))
 const legacy=doc.sets.filter(x=>x.analysisStatus==='legacy'&&!x.sessionId&&!x.blockId)
 if(legacy.length)_sh.append(legacyItem(legacy))
}
if(_hs)_hs.onclick=()=>sessionAction(async adapter=>{
 historyVisible=!historyVisible
 $('sessionPanel').hidden=_sh.hidden=!historyVisible
 _hs.setAttribute('aria-expanded',String(historyVisible))
 if(historyVisible)await refreshSessionUI(adapter)
})
if(_ns){
 $('sessionFilters').onsubmit=e=>{e.preventDefault();return sessionAction(renderHistory)}
 $('clearFilters').onclick=()=>{
  $('sessionFilters').reset()
  return sessionAction(renderHistory)
 }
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
/* Reconciliación DURABLE y compartida de perfiles vinculados: se repite al
   arranque (y tras cada mutación) y reconstruye cada entrada barra.2.* con
   revId DESDE los sets commiteados. Una entrada cuyo set ya no existe se quita
   (borrado fantasma); una existente se re-sincroniza a best/n/loss reales de
   sus reps (edición de inclusión/exclusión fallida). Idempotente: correrla
   muchas veces no cambia nada si ya está alineada. */
async function reconcileProfileFromStore(adapter){
 const sets=await adapter.all('sets')
 const byId=new Map(sets.map(s=>[s.id,s]))
 /* Tombstones DURABLES en IndexedDB (mismo store que los datos): sólo se quita
   del perfil una entrada cuyo revId está marcado COMO BORRADO y cuyo set YA no
   existe. Un set restaurado (vino de un respaldo) manda sobre la marca vieja. */
 const tomb=await adapter.all('tomb')
 const deleted=new Set()
 for(const t of tomb)for(const id of (t.setIds||[]))deleted.add(id)
 const S=self.BARRA_SESSIONS
 let changed=false
 /* Recorre CADA clave barra.2.* con su documento propio y lo reescribe sólo si
   cambió (incluye cambios sólo de kg/RPE), preservando settings y filas sin
   revId. eachProfile parsea un doc por clave; aquí se conserva la asociación. */
 const keys=[]
 for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k&&k.startsWith('barra.2.'))keys.push(k)}
 for(const k of keys){
  let d
  try{d=JSON.parse(localStorage.getItem(k))}catch(_){continue}
  if(!d||!Array.isArray(d.entries))continue
  const n=d.entries.length
  d.entries=d.entries.filter(e=>!e.revId||(byId.has(e.revId)?byId.get(e.revId).includeInProfile!==false:!deleted.has(e.revId)))
  let docChanged=d.entries.length!==n
  for(const e of d.entries){
   if(!e.revId)continue
   const s=byId.get(e.revId)
   if(!s)continue /* standalone: se conserva intacta */
   if(e.kg!==s.loadKg){e.kg=s.loadKg;docChanged=true}
   if((e.rpe??null)!==(s.rpe??null)){e.rpe=s.rpe??null;docChanged=true}
   if(s.analysisStatus==='legacy')continue // No inventar un conteo ni una pérdida.
   const reps=await adapter.where('reps','setId',s.id)
   const sum=S.summarizeSet(s,reps)
   if(e.best!==sum.bestMeanMs||e.n!==sum.includedReps||e.loss!==sum.finalLossPct){
    e.best=sum.bestMeanMs;e.n=sum.includedReps;e.loss=sum.finalLossPct;docChanged=true
   }
  }
  if(docChanged){localStorage.setItem(k,JSON.stringify(d));changed=true;if(k===key())entries=d.entries}
 }
 if(changed)loadProfile() /* recarga y renderiza el perfil activo tras escribir */
 return changed
}
/* Registra ids de sets borrados de verdad para la reconciliación durable. */
function reconAddDeleted(ids){
 if(!ids||!ids.length)return
 try{
  let a=[];try{a=JSON.parse(localStorage.getItem('barra.recon.deleted')||'[]')}catch(_){}
  const s=new Set(a);let hit=false
  for(const id of ids)if(!s.has(id)){s.add(id);hit=true}
  if(hit)localStorage.setItem('barra.recon.deleted',JSON.stringify([...s]))
 }catch(_){}
}
let renderComparison=null
async function compareHistory(adapter,s,hist){
 const others=hist.filter(t=>t.id!==s.id)
 if(!others.length)throw new Error(ui('Necesitás dos sesiones para comparar.'))
 const label=t=>sessionLabel(t)+' · '+t.id.slice(-4)
 $('compareBase').textContent='Base · '+label(s)
 choices($('compareOther'),others.map(t=>[t.id,label(t)]))
 if(await dialogResult($('compareDialog'))!=='save')return
 const other=others.find(t=>t.id===$('compareOther').value)
 const doc=await BARRA_SESSIONS.createStore(adapter).exportAll()
 const result=BARRA_SESSIONS.compareSessions(sessionMetrics(doc,s),sessionMetrics(doc,other))
 renderComparison=()=>{
 const box=$('sessionCompare')
 box.replaceChildren()
 box.append(node('b',ui('Cambio de ')+label(s)+ui(' a ')+label(other)))
 if(result.algoMismatch)box.append(node('p',ui('Se usaron versiones distintas del algoritmo.'),'hot'))
 if(!result.matched.length)box.append(node('p',ui('No hay grupos con el mismo ejercicio, variación, vista y carga.')))
 const group=x=>{
  const fields=x.key.split('|')
  const weight=measureText(fields.pop())
  return [...fields.map(ui).filter(Boolean),weight+' kg'].join(' · ')
 }
 for(const x of result.matched)box.append(node('p',group(x)+ui(' · cambio de mejor media ')+fmt(x.deltaBestMeanMs)+ui(' m/s · cambio de volumen ')+fmt(x.deltaVolumeKg)+' kg'))
 for(const x of result.unmatched)box.append(node('p',group(x)+ui(' · Solo en ')+label(x.side==='a'?s:other)))
 box.hidden=false
 }
 renderComparison()
 $('sessionCompare').scrollIntoView({block:'nearest'})
}
if(_sh)_sh.onclick=e=>{
 const b=e.target.closest?.('button[data-act]')
 if(!b)return
 const {act,id,setId}=b.dataset
 return sessionAction(async adapter=>{
  const hist=await BARRA_SESSIONS.listHistory(adapter)
  const s=hist.find(x=>x.id===id)
  if(!s)throw new Error(ui('La sesión ya no está disponible.'))
  if(act==='compare')return compareHistory(adapter,s,hist)
  if(act==='resume'){
   if(s.status!=='active')throw new Error(ui('La sesión terminó. Usá Reabrir para continuar.'))
   showStatus($('sessionStatus'),'Sesión reanudada.')
  }else if(act==='reopen'){
   const current=hist.find(x=>x.status==='active'&&x.id!==id)
   if(current&&$('sessionDialog')&&!confirm(ui('¿Terminar ')+sessionLabel(current)+ui(' y reabrir ')+sessionLabel(s)+'?'))return
   checked(await BARRA_SESSIONS.reopenSession(adapter,id))
   showStatus($('sessionStatus'),'Sesión reabierta.')
  }else if(act==='editSession'){
   const fields=await sessionFields(s)
   if(!fields)return
   checked(await BARRA_SESSIONS.editSession(adapter,id,fields))
  }else if(act==='edit'){
   const doc=await BARRA_SESSIONS.createStore(adapter).exportAll(id)
   const sets=orderedSets(doc.blocks,doc.sets,s)
   const set=setId?sets.find(x=>x.id===setId):sets.at(-1)
   if(!set)throw new Error(ui('No se encontró la serie.'))
   const patch=await setFields(set)
   if(!patch)return
   const result=checked(await BARRA_SESSIONS.editSet(adapter,set.id,patch))
   if(reconcileProfileSet(set.id,{kg:result.set.loadKg,rpe:result.set.rpe??null}))loadProfile()
  }else if(act==='delete'||act==='deleteSet'){
   const item=act==='delete'?ui('la sesión ')+sessionLabel(s)+ui(' con todas sus series'):ui('esta serie con todas sus repeticiones')
   if(!confirm(ui('¿Borrar ')+item+ui('? También se quitarán los datos vinculados del perfil.')))return
   const res=checked(act==='delete'?await BARRA_SESSIONS.deleteSession(adapter,id):await BARRA_SESSIONS.deleteSet(adapter,setId,id))
   const ids=res.setIds||[setId]
   reconAddDeleted(ids)
   if(reconcileProfileDelete(ids))loadProfile()
   showStatus($('sessionStatus'),act==='delete'?'Sesión borrada.':'Serie borrada.')
  }else if(act==='assign'){
   checked(await BARRA_SESSIONS.assignLegacy(adapter,setId,id,{variation:b.previousElementSibling?.value||null}))
   showStatus($('sessionStatus'),'Resumen asignado a ',sessionLabel(s)+'.')
  }else if(act==='toggleRep'){
   checked(await BARRA_SESSIONS.setRepIncluded(adapter,id,setId,b.dataset.repId,b.dataset.include==='true'))
   loadProfile()
  }else if(act==='restoreExcluded'){
   const res=checked(await BARRA_SESSIONS.restoreExcluded(adapter,id))
   loadProfile()
   showStatus($('sessionStatus'),'Repeticiones recuperadas · ',res.restored)
  }
  await refreshSessionUI(adapter)
 })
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
 }catch(e){sessionError(e)}
}
function extra(m,i){
 let v=reps[i].mean
 return [fmt(m.loss[i]),m.goal?fmt(v-m.goal):'—',m.kg?Math.round(m.kg*9.81*v):'—']
}
function showMetrics(m){
 const more=$('extraStats')
 more?.replaceChildren()
 $('stats').replaceChildren();$('bars').replaceChildren()
 $('saveSet').disabled=!!(usingHevy()||example||warning||!m.kg||!m.n||(reviewSource===all&&lastSnap&&!lastSnap.pending))
 const saved=$('saved')
 if(usingHevy())saved.textContent=example
  ?ui('El CSV excluye la carga de Hevy y sus cálculos.')
  :ui('Comparación temporal. El CSV excluye la carga y sus cálculos. Para guardar, desvinculá la serie e ingresá la carga.')
 else if(example)saved.textContent=more?'':ui('El ejemplo no se guarda en el perfil.')
 else if(warning)saved.textContent=ui('Serie parcial.')
 else if(!m.kg)saved.textContent=ui('Ingresá la carga para ver la potencia y guardar.')
 else if(reviewSource===all&&lastSnap)saved.textContent=lastSnap.pending?ui('Serie pendiente. Usá Reintentar.'):ui('Serie guardada en ')+ui(lastSnap.lift)
 else saved.textContent=''
 if(!m.n){$('summary').textContent=ui('Sin repeticiones');return}
 let list=[[ui('Mejor media'),fmt(m.best)+' m/s'],[ui('Media de la serie'),fmt(m.mean)+' m/s'],[ui(more?'Pico':'Pico máximo'),fmt(m.peak)+' m/s'],[ui('Pérdida final'),m.n>1?fmt(m.loss.at(-1))+' %':'—']]
 if(m.kg)list.push([ui('Volumen'),fmt(m.volume)+' kg'],[ui(more?'Potencia':'Potencia media'),Math.round(m.kg*9.81*m.mean)+' W'])
 if(m.intensity)list.push([ui('Carga / 1RM'),fmt(m.intensity)+' %'])
 const stat=([a,b])=>'<div><small>'+a+'</small><b>'+b+'</b></div>'
 if(more){
  const headline=[['Mejor',m.best,'m/s'],['Promedio',m.mean,'m/s'],['Pérdida',m.n>1?m.loss.at(-1):null,'%']]
  $('stats').innerHTML=headline.map(([name,value,unit])=>
   stat([ui(name),value==null?'—':fmt(value)+' <span>'+unit+'</span>'])
  ).join('')
  more.innerHTML=[list[2],...list.slice(4)].map(stat).join('')
 }else $('stats').innerHTML=list.map(stat).join('')
 let max=Math.max(m.best,m.goal||0)*1.05
 reps.forEach((r,i)=>{
 let el=document.createElement(more?'button':'div');el.className='speed'+(m.limit&&m.loss[i]+1e-8>=m.limit?' hot':r.mean===m.best?' fastest':'')
 el.innerHTML='<b>'+(more?icon(actionIcons.play):'')+(i+1)+'</b><div><i style="width:'+100*r.mean/max+'%"></i>'+(m.goal?'<em style="left:'+100*m.goal/max+'%"></em>':'')+'</div><b>'+fmt(r.mean)+'</b><span>'+fmt(m.loss[i])+' %</span>'
 if(more){
  el.setAttribute('aria-label',ui('Reproducir')+' · '+(i+1)+' · '+fmt(r.mean)+' m/s · '+fmt(m.loss[i])+' %')
  el.onclick=()=>playRep(r)
 }
 $('bars').append(el)
 })
 if(more){
  $('summary').textContent=''
  if(m.limit && m.first){
   const alert=document.createElement('strong')
   alert.textContent=ui('Límite del ')+measureText(m.limit)+ui(' % alcanzado en la repetición ')+m.first+'.'
   $('summary').append(alert)
  }else if(m.limit){
   $('summary').append(ui('No alcanzaste el límite del ')+measureText(m.limit)+' %.')
  }
  return
 }
 $('summary').textContent=(m.goal?m.hit+ui(' de ')+m.n+ui(m.hit===1?' alcanzó ':' alcanzaron ')+fmt(m.goal)+' m/s. ':'')+(m.limit?(m.first?ui('Límite del ')+measureText(m.limit)+ui(' % alcanzado en la repetición ')+m.first+'.':ui('No alcanzaste el límite del ')+measureText(m.limit)+' %.'):'')
}
function exportData(){
 // También se excluyen potencia, volumen e intensidad, que revelarían la carga.
 const config=configValues()
 if(usingHevy())config.kg=null
 let m=metrics(reps,config)
 return [ui('Ejercicio;Angulo;Carga_kg;Diametro_cm;Rep;Media_m_s;Perdida_pct;Delta_objetivo_m_s;Potencia_gravedad_W;Pico_m_s;Recorrido_cm;Duracion_s;Inicio_s;Objetivo_m_s;Limite_pct;Primera_rep_limite;Media_serie_m_s;Volumen_kg;1RM_real_kg;Intensidad_pct;RPE;Estado'),...reps.map((r,i)=>[ui(lift),ui(viewName()),m.kg,Number($('diam').value),i+1,fmt(r.mean),...extra(m,i),fmt(r.peak),fmt(r.dist*100),fmt(r.duration),fmt(r.t),m.goal,m.limit,m.first,fmt(m.mean),m.volume||null,m.rm,m.intensity?fmt(m.intensity):null,m.rpe,example?ui('Simulado'):warning?ui('Parcial'):ui('Completo')].map(x=>x==null||x==='—'?'':String(x).replace('.',globalThis.BARRA_I18N?.decimal??',')).join(';'))]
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
  if(tries++>100||typeof setTimeout!=='function')throw new Error(ui('No se cargó el historial de sesiones.'))
  await new Promise(r=>setTimeout(r,50))
 }
 const adapter=await BARRA_IDB.open()
 const migration=await BARRA_SESSIONS.initSessions(adapter,typeof localStorage!=='undefined'?localStorage:null)
 if(migration?.migrated)loadProfile() // Incluye los revId de los resúmenes vinculados.
 /* Reconciliación durable de perfiles vinculados: se repite en CADA arranque,
    así un borrado o una edición de inclusión cuyo perfil falló se corrige al
    reiniciar (quita contribuciones fantasma y re-sincroniza best/n/loss). */
 try{await reconcileProfileFromStore(adapter)}catch(e){sessionError(e)}
 await refreshSessionUI(adapter)
 /* Recuperá o revertí TODAS las operaciones pendientes durables (claveadas por
    revId, no sólo la última): si el set ya commiteó en la sesión, limpiá SÓLO
    ese registro y conservá la contribución; si la tx de sesión abortó, deshacé
    la contribución de perfil de esa revisión, reconciliá la memoria y la UI
    ANTES de habilitar ediciones y restaurá la identidad en la cola de reintento
    (fuente de verdad única y transaccional: nunca quedan dos revIds para un
    mismo set ni una fila de perfil fantasma que el próximo refresh re-escribe). */
 for(const pend of readPendingOps()){
  let committed=null
  try{if(pend.sessionId)committed=await adapter.get('sets',pend.replaceSetId||pend.id)}catch{continue}
  if(pend.replaceSetId&&committed?.lastReviewId!==pend.id)committed=null
  if(committed&&committed.sessionId===pend.sessionId){
   for(const k of ['blockId','loadKg','bestMeanMs','n','lossPct','rpe','includeInProfile'])if(k in committed)pend[k]=committed[k]
   if(ensureProfileContribution(pend)){clearPendingOp(pend.id);continue}
   /* Session committed, profile is still pending. Keep it retryable. */
   if(!pendingQueue.some(x=>x.id===pend.id))pendingQueue.push(pend)
   continue
  }
  revertProfileContribution(pend.id)
  /* Reconciliá la entrada en memoria y la UI ya: sin esto, el próximo refresh()
     (el input de kg llama persist) re-escribe la fila vieja y terminás con dos
     revIds de perfil para un mismo set almacenado. */
  const n=entries.length
  entries=entries.filter(e=>e.revId!==pend.id)
  if(entries.length!==n)profile()
  /* La revisión se recupera mediante un reintento explícito por ID. */
  if(!pendingQueue.some(x=>x.id===pend.id))pendingQueue.push(pend)
 }
 renderPendingReviews()
}
if(_ns){
 _ns.disabled=_hs.disabled=true
 bootSessions().catch(sessionError).finally(()=>{
  sessionsReady=true
  _ns.disabled=_hs.disabled=false
 })
}

globalThis.BARRA_I18N?.onChange(()=>{
 for(const [element,{label,detail}] of messages)element.textContent=ui(label)+detail
 profile()
 for(const button of $('targets').children)button.textContent=fmt(+button.value)+' m/s'
 if(!_ns)return
 displayActive(activeSession,activeSets)
 renderPendingReviews()
 if(historyVisible){
  renderComparison?.()
  BARRA_IDB.open().then(adapter=>renderHistory(adapter,true)).catch(sessionError)
 }
})

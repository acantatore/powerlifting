const $=id=>document.getElementById(id), canvas=$('screen'),ctx=canvas.getContext('2d',{willReadFrequently:true}),v=$('v'),lime='#c2fa51'
const icon=d=>'<svg aria-hidden="true" viewBox="0 0 28 28"><path d="'+d+'"/></svg>'
const actionIcons={
 chart:'M4 4v20h20M8 18l5-8 4 4 7-10',
 download:'M14 4v13m-6-6 6 6 6-6M5 18v5h18v-5',
 play:'M8 5v18l14-9z',close:'M7 7l14 14M7 21L21 7',
 back:'M18 6l-8 8 8 8M6 6v16',next:'M10 6l8 8-8 8M22 6v16'
}
for(const button of document.querySelectorAll?.('[data-icon]')??[]){
 button.insertAdjacentHTML('afterbegin',icon(actionIcons[button.dataset.icon]))
}
let lift='Sentadilla'
let hevyPanel=null,linkedSet=null
const demoClips={
 'Sentadilla': {file:'demo.mp4',x:320,y:106},
 'Banca': {file:'bench-demo.mp4',x:240,y:158},
 'Peso muerto': {file:'deadlift-demo.mp4',x:320,y:360}
}
function selectLift(next,fromHevy=false){
 if(busy||lift===next)return
 if(!fromHevy)hevyPanel?.changeLift(next)
 // Cada ejemplo tiene su propia trayectoria y calibración.
 if(example)resetVideo()
 if(rearView&&next!=='Sentadilla')setView(false)
 lift=next
 $('views').hidden=lift!=='Sentadilla'
 loadProfile()
 for(const tab of $('tabs').children){
  tab.classList.toggle('sel',tab.dataset.lift===lift)
  tab.setAttribute('aria-pressed',tab.dataset.lift===lift)
 }
 if(points.length>=2)calculate()
 else if(!$('work').hidden&&!marks.length&&!disc?.active)suggestDisc()
}
;['Sentadilla','Banca','Peso muerto'].forEach((n,i)=>{
 let b=document.createElement('button')
 b.dataset.lift=n
 b.setAttribute('aria-pressed',i===0)
 b.innerHTML=icon(['M3 8h22M6 5v6m16-6v6M14 5a2 2 0 1 0-.1 0M10 8l-2 5 5 4-6 2-2 6m8-8 7 2 2 6M18 8l2 5-7 4','M2 19h23M5 19v6m17-6v6M4 15a2 2 0 1 0 .1 0M8 16h11l6 7M11 16V6M5 6h13M7 3v6m9-6v6','M19 7a2.5 2.5 0 1 0-.1 0M16 9l-8 5 5 4-2 7m5-16 1 11M3 20h22M6 17v6m16-6v6'][i])+n
 b.onclick=()=>selectLift(n)
 if(!i)b.className='sel';$('tabs').append(b)
})
;[['M3 7h15v14H3zM18 12l7-4v12l-7-4','Filmá de perfil','Cámara fija y disco completo a la vista.'],['M3 11V4h7m8 0h7v7M3 17v7h7m8 0h7v-7M14 8v12M8 14h12','Calibrá el disco','Ajustá el contorno y confirmá el diámetro.'],['M4 4v20h21M9 18v-5m6 5V7m6 11V10','Revisá la serie','Compará las subidas y exportá los datos.']].forEach(([d,a,b])=>$('tips').innerHTML+='<div class=row>'+icon(d)+'<div><b>'+a+'</b><small>'+b+'</small></div></div>')
window.BARRA_I18N?.bind($('tabs'))
window.BARRA_I18N?.bind($('tips'))
// Shared flat artwork for the upload button and embedded analyzer.
function barbell(){
 const parts=[]
 function plate(x,side,face,rim){
  parts.push(`<path fill="${side}" d="M${x} -116a70 116 0 0 0 0 232h31v-232Z"/>
   <ellipse cx="${x+31}" rx="70" ry="116" fill="${face}"/>
   <ellipse cx="${x+31}" rx="61" ry="103" stroke="${rim}" stroke-width="3"/>
   <ellipse cx="${x+31}" rx="42" ry="73" fill="${side}" stroke="${rim}" stroke-width="2"/>`)
 }
 plate(-90,'#363c42','#1a1d21','#69727b')
 plate(-52,'#434a50','#1a1d21','#879098')
 plate(-14,'#81ad30',lime,'#222b12')
 return `<g transform="translate(243 148) rotate(-19) scale(.94)" stroke="#101113" stroke-width="4">
  <path fill="#a8b0b8" d="M-248 -9h210v18h-210Z"/>
  ${parts.join('')}
  <ellipse cx="17" rx="22" ry="37" fill="#262b2f"/>
  <path fill="#b9c2ca" d="M17 -20a12 20 0 0 0 0 40h174v-40Z"/>
  <path stroke="#647079" d="M28 10h156"/>
  <ellipse cx="191" rx="12" ry="20" fill="#58616a"/>
  <ellipse cx="191" rx="5" ry="10" fill="#191b1d" stroke="none"/>
 </g>
 <g stroke="${lime}" stroke-width="3">
  <path d="M446 54v191" stroke-dasharray="4 10"/>
  <path d="M436 64l10-10 10 10m-20 171 10 10 10-10"/>
 </g>`
}
$('art').innerHTML=barbell()
let busy=false,halt=false,marks=[],points=[],reps=[],all=[],url,example=false,start=0,scale,warning='',unsaved=false
let rearView=false
const viewName=()=>rearView?'¾ trasero':'Perfil'
const requiredMarks=()=>rearView?3:2
function setView(value){
 if(busy||rearView===value)return
 rearView=value
 $('side').setAttribute('aria-pressed',String(!value))
 $('rear').setAttribute('aria-pressed',String(value))
 $('rearHelp').hidden=!value
 $('tips').querySelector('b').textContent=value?tr('Filmá a ¾ trasero'):tr('Filmá de perfil')
 loadProfile()
 if(!$('work').hidden&&v.readyState>=2){
  if(example){loadVideo();return}
  let t=points.length?start:v.currentTime
  resetMarks();v.currentTime=t;suggestDisc()
 }
}
$('side').onclick=()=>setView(false)
$('rear').onclick=()=>setView(true)
function paint(source=v){
 let w=canvas.width,h=canvas.height
 if(example&&rearView){
  ctx.fillStyle='#171c1e';ctx.fillRect(0,0,w,h)
  ctx.drawImage(source,w*.15,0,w*.70,h)
 }else ctx.drawImage(source,0,0,w,h)
}
let currentMessage=''
function msg(value){
 currentMessage=value
 $('msg').textContent=messageText(value)
}
function messageText(value){
 return value.split(' · ').map(part=>part.replace(/^(Vista previa|Analizando)( \d+ %)$/,(_,label,progress)=>tr(label)+progress)).map(tr).join(' · ')
}
function demoTitle(){return tr('Ejemplo simulado · ')+tr(viewName())+' · '+tr('2 repeticiones')}
const detectButton=$('detectDisc')
let pendingScan=false
const disc=window.createDiscCalibration?.(canvas,()=>!busy&&!v.seeking&&!points.length,(next,count)=>{
 marks=next
 if(!count)msg('No se detectó el disco. Tocá el borde superior.')
 else if(!marks.length)msg('Tocá el disco que querés seguir.')
 else{
  window.BARRA_ONPHASE?.('calibrating')
  msg('Disco detectado. Arrastrá para ajustar.')
 }
 draw()
})
function manualPrompt(){
 msg(rearView?'Con la barra fuera del rack, tocá el borde superior del disco grande antes de bajar.':'Elegí el inicio y tocá el borde superior del disco.')
}
function updateCalibrationButton(){
 if(detectButton){
  detectButton.hidden=!disc||example||!!points.length
  detectButton.disabled=busy||v.seeking
 }
 $('clear').textContent=tr(disc?.active?'Marcar a mano':'Recalibrar')
}
function stopCalibration(){
 pendingScan=false
 disc?.reset()
 updateCalibrationButton()
}
// A local video can still be seeking when its first frame loads. Keep a
// single request until that frame is readable, even after rapid scrubbing.
function suggestDisc(){
 if(!disc||example||points.length||busy||marks.length)return
 pendingScan=true
 msg('Buscando el disco')
 scanReadyFrame()
}
function scanReadyFrame(){
 if(!pendingScan||busy||v.seeking||v.readyState<2||marks.length||points.length)return
 pendingScan=false
 disc.scan(()=>{
  if(busy||marks.length||points.length)return null
  if(v.seeking||v.readyState<2){pendingScan=true;return null}
  paint()
  return ctx.getImageData(0,0,canvas.width,canvas.height)
 },rearView)
}
v.oncanplay=scanReadyFrame
let videoRequest=0,videoBlob=null,analysisSource=''
async function loadVideo(f){
 if(busy)return
 window.BARRA_INSIGHTS?.clear()
 stopCalibration()
 const request=++videoRequest
 if(url)URL.revokeObjectURL(url)
 url=null
 if(linkedSet)linkedSet.previousKg=''
 hevyPanel?.update(null)
 example=!f;unsaved=true;$('rpe').value='';$('saved').textContent='';$('error').textContent='';$('fileName').textContent=f?f.name:demoTitle()
 if(!linkedSet)$('kg').value=''
 $('diam').value=45
 // Algunos servidores estáticos y la caché devuelven el MP4 completo
 // sin rangos. Un blob permite buscar cada cuadro aun sin conexión.
 const path=(self.BARRA_DEMO_BASE||'')+demoClips[lift].file
 if(!f&&location.protocol!=='file:'){
  try{
   const response=await fetch(path)
   if(!response.ok)throw Error()
   f=await response.blob()
  }catch{
   if(request===videoRequest)v.onerror()
   return
  }
  if(request!==videoRequest)return
 }
 videoBlob=f||null
 v.src=f?(url=URL.createObjectURL(f)):path
 /* El embed re-aplica su configuración autoritativa tras limpiar kg/diam. */
 if(window.BARRA_ONWORK)window.BARRA_ONWORK()
 if(window.BARRA_EMBED_REAPPLY)window.BARRA_EMBED_REAPPLY()
}
$('demo').onclick=()=>loadVideo()
$('file').onchange=e=>{if(e.target.files.length)loadVideo(e.target.files[0]);e.target.value=''}
$('drop').ondragover=e=>e.preventDefault()
$('drop').ondrop=e=>{e.preventDefault();if(e.dataTransfer.files.length)loadVideo(e.dataTransfer.files[0])}
v.onerror=()=>{$('error').textContent=tr('No se pudo abrir el video. Probá exportarlo como MP4 con H.264.')}
v.onloadeddata=()=>{
 if(!isFinite(v.duration)||!v.duration)return v.onerror()
 let k=Math.min(1,900/Math.max(v.videoWidth,v.videoHeight))
 canvas.width=Math.round(k*v.videoWidth);canvas.height=Math.round(k*v.videoHeight)
 $('seek').max=Math.max(0,v.duration-.01);$('work').hidden=false;$('drop').hidden=true;$('tips').hidden=true
 trimStart=trimEnd=null
 if($('trimming')){
  $('trimming').open=$('breakdown').open=false
  $('work').scrollIntoView({block:'start'})
 }
 resetMarks()
 if(example){
  $('fileName').textContent=demoTitle()
  const {x,y}=demoClips[lift]
  marks=[[x,y-90],[x,y+90]]
  if(rearView)marks.push([383,106])
  draw();run()
 }else suggestDisc()
}
function resetVideo(){
 stopCalibration()
 videoRequest++
 videoBlob=null
 window.BARRA_INSIGHTS?.clear()
 closeReview()
 hevyPanel?.update(null)
 if(linkedSet)linkedSet.previousKg=''
 example=false
 unsaved=false
 v.removeAttribute('src');v.load();$('work').hidden=true;setResults(false);$('drop').hidden=$('tips').hidden=false;points=[];reps=[];all=[];if(url)URL.revokeObjectURL(url);url=null
 if(window.BARRA_ONWORK)window.BARRA_ONWORK()
 if(window.BARRA_ONPHASE)window.BARRA_ONPHASE('idle')
}
$('reset').onclick=resetVideo
/* Reset cancelable para el embed: frena el loop, espera a que termine el
   análisis en curso y recién entonces limpia video, marcas y resultados. */
window.BARRA_RESET=()=>new Promise(ok=>{
 halt=true
 const wait=()=>{if(busy)return setTimeout(wait,40);resetVideo();ok()}
 wait()
})
function resetMarks(){
 stopCalibration()
 window.BARRA_INSIGHTS?.clear()
 closeReview();hevyPanel?.update(null);remark=false;recovery=null;$('resume').hidden=true;unsaved=true;marks=[];points=[];reps=[];all=[];setResults(false);if(window.BARRA_ONWORK)window.BARRA_ONWORK();if(window.BARRA_ONPHASE)window.BARRA_ONPHASE('idle');manualPrompt();draw()
}
if(detectButton)detectButton.onclick=()=>{
 if(busy||v.seeking||example||points.length)return
 // An explicit retry on another frame overrides an earlier start marker.
 // Automatic suggestions never move the user's trim boundaries.
 if(trimStart!=null)trimStart=v.currentTime
 resetMarks()
 suggestDisc()
}
$('clear').onclick=()=>{
 const manual=disc?.active
 const reviewing=$('seriesData')&&!$('out').hidden
 resetMarks()
 if(!manual)suggestDisc()
 if(reviewing){
  $('seek').focus({preventScroll:true})
  $('work').scrollIntoView({block:'start'})
 }
}
function center(){let [[a,b],[c,d]]=marks;return [(a+c)/2,(b+d)/2,rearView?(d-b)/2:Math.hypot(c-a,d-b)/2]}
function draw(p,source=v){
 paint(source)
 const clock=p?.t??v.currentTime
 $('seek').value=clock;$('time').textContent=clock.toFixed(2)+' s'
 $('run').disabled=busy||marks.length!==requiredMarks()||!!points.length
 $('preview').disabled=$('run').disabled
 if(!busy)updateCalibrationButton()
 showDiameter()
 $('trim').hidden=busy||!!points.length
 showRange()
 magnify()
 if(!busy&&!points.length)disc?.overlay(ctx,lime)
 if(!marks.length)return
 ctx.lineWidth=2;ctx.strokeStyle=lime;ctx.fillStyle=lime
 if(marks.length===1){ctx.beginPath();ctx.arc(...marks[0],5,0,7);ctx.fill();return}
 let [x,y,r]=center()
 if(!p&&points.length)p=points.reduce((a,b)=>Math.abs(a.t-clock)<Math.abs(b.t-clock)?a:b)
 if(p){x=p.x;y=p.y;ctx.beginPath();for(let a of points)if(a.t<=p.t)ctx.lineTo(a.x,a.y);ctx.stroke()}
 ctx.beginPath();if(rearView){
  if(marks.length===2){ctx.moveTo(x,y-r);ctx.lineTo(x,y+r);ctx.moveTo(x-r,y);ctx.lineTo(x+r,y)}
  else ctx.ellipse(x,y,Math.abs(marks[2][0]-center()[0]),r,0,0,Math.PI*2)
 }else ctx.arc(x,y,r,0,7)
 ctx.stroke();ctx.beginPath();ctx.moveTo(x-10,y);ctx.lineTo(x+10,y);ctx.moveTo(x,y-10);ctx.lineTo(x,y+10);ctx.stroke()
 if(!busy && !$('out').hidden){
  window.BARRA_GHOST?.draw(ctx,clock)
  window.BARRA_STICKING?.draw(ctx,clock)
 }
}
canvas.onclick=e=>{
 if(busy||v.seeking||(points.length&&!remark))return
 let b=canvas.getBoundingClientRect()
 if(remark)return run(false,[(e.clientX-b.left)*canvas.width/b.width,(e.clientY-b.top)*canvas.height/b.height])
 if(disc?.active)return
 pendingScan=false
 disc?.cancel()
 if(marks.length===requiredMarks())marks=[]
 marks.push([(e.clientX-b.left)*canvas.width/b.width,(e.clientY-b.top)*canvas.height/b.height])
 if(window.BARRA_ONPHASE&&marks.length)window.BARRA_ONPHASE('calibrating')
 if(marks.length===2&&(center()[2]<16||marks[1][1]<=marks[0][1])){resetMarks();msg('Marcá de arriba hacia abajo. El disco debe medir al menos 32 píxeles.');return}
 if(rearView&&marks.length>=2){
  let [x,y,r]=center()
  if(Math.abs(marks[0][0]-marks[1][0])>r*.72){resetMarks();msg('Alineá los puntos superior e inferior en vertical. Volvé a marcar arriba.');return}
  if(marks.length===3){
   let width=Math.abs(marks[2][0]-x)
   if(width<Math.max(9,r*.3)||width>r*1.05||Math.abs(marks[2][1]-y)>r*.32){
    marks.pop();msg('Tocá el borde lateral a media altura. Si el disco se ve muy angosto, filmá más de costado.');draw();return
   }
   msg('Verificá que el óvalo siga el contorno del disco y confirmá el diámetro real.')
  }else msg('Tocá el borde izquierdo o derecho de la misma cara sobre la línea horizontal.')
  draw();return
 }
 msg(marks.length===1?'Tocá el borde inferior del mismo disco.':'Revisá el círculo y el diámetro.')
 draw()
}
function move(t){
 playId++;remark=false
 if(!points.length)resetMarks()
 v.currentTime=Math.min(+$('seek').max,Math.max(0,t))
 if(!points.length){updateCalibrationButton();suggestDisc()}
}
$('seek').oninput=e=>move(+e.target.value)
$('back').onclick=()=>move(v.currentTime-1/30)
$('next').onclick=()=>move(v.currentTime+1/30)
v.onseeked=()=>{
 if(busy)return
 draw()
 scanReadyFrame()
}
function seek(t){return new Promise((ok,fail)=>{
 let done=()=>{clearTimeout(timer);ok()},timer=setTimeout(()=>{v.removeEventListener('seeked',done);fail()},6000)
 v.addEventListener('seeked',done,{once:true});v.currentTime=t
})}
// The embedded analyzer uses a text status instead of the standalone progress bar.
let progressLabel=''
function updateProgress(percent){
 const bar=$('progress')
 if(!bar)return msg(progressLabel+' '+percent+' %')
 if(bar.value===percent && $('percent').textContent)return
 bar.value=percent
 $('percent').textContent=percent+'%'
}
function updateActiveLift(){
 const load=$('kg')
 const suffix=load.value&&load.checkValidity()?' · '+load.value+' kg':''
 $('activeLift').textContent=tr(lift)+(example?' · '+tr('Ejemplo'):suffix)
 $('activeAngle').textContent=tr(viewName())+' · '+$('diam').value+' cm'
 $('progressLabel').textContent=tr(progressLabel)
}
function lock(on,preview=false){
 busy=on;$('rear').disabled=$('side').disabled=on;for(let id of ['clear','reset','seek','back','next','diam','preview','setStart','setEnd','whole'])$(id).disabled=on
 $('stop').hidden=!on;$('run').hidden=on
 if(on)progressLabel=preview?'Vista previa':'Analizando'
 if($('analysisProgress')){
  $('analysisProgress').hidden=$('activeLift').hidden=$('activeAngle').hidden=!on
  $('msg').hidden=on
  if(on){
   updateActiveLift()
   updateProgress(0)
  }
 }
 if(window.BARRA_ONPHASE)window.BARRA_ONPHASE(on?'analyzing':'phase-done')
}
$('stop').onclick=()=>halt=true
function frame(source=v){
 paint(source)
 return ctx.getImageData(0,0,canvas.width,canvas.height).data
}
let trimStart=null,trimEnd=null,recovery=null,remark=false
function showRange(){
 $('range').textContent=fmt(trimStart??v.currentTime)+' – '+fmt(trimEnd??+$('seek').max)+' s'
}
$('setStart').onclick=()=>{trimStart=v.currentTime;showRange()}
$('setEnd').onclick=()=>{
 trimEnd=v.currentTime
 trimStart??=0
 move(trimStart)
 showRange()
}
$('whole').onclick=()=>{trimStart=0;trimEnd=null;move(0);showRange()}
function magnify(){
 const z=$('zoom')
 z.hidden=busy||!!points.length||!marks.length||disc?.active
 if(z.hidden)return
 const g=z.getContext('2d')
 g.fillStyle='#080909';g.fillRect(0,0,320,110)
 const size=Math.min(canvas.width,canvas.height)/9
 marks.slice(0,2).forEach(([x,y],i)=>{
  g.drawImage(canvas,x-size/2,y-size/2,size,size,160*i+25,0,110,110)
  g.strokeStyle=lime
  g.beginPath();g.moveTo(160*i+25,55);g.lineTo(160*i+135,55);g.stroke()
 })
}
$('resume').onclick=async()=>{
 closeReview()
 try{await seek(recovery)}catch{return msg('No se pudo volver al cuadro perdido.')}
 if(recovery==null||Math.abs(v.currentTime-recovery)>.001)return
 remark=true
 msg('Tocá el centro del disco en este cuadro para retomar el seguimiento.')
}
function tracker(data,x,y,r,useDisc=false){
 const adaptive=rearView||useDisc
 let rx=rearView?Math.abs(marks[2][0]-x):r
 let w=canvas.width,h=canvas.height,size=Math.max(6,Math.round(r*.36)),step=Math.ceil(size/11),offset=[],ref=[],mean=0
 let halfWidth=size,halfHeight=size
 if(adaptive){halfWidth=Math.round(rx*.88);halfHeight=Math.round(r*.88)}
 function value(d,k){return (d[k]+2*d[k+1]+d[k+2])/4}
 x=Math.round(x);y=Math.round(y)
 if(x<halfWidth||y<halfHeight||x+halfWidth>=w||y+halfHeight>=h)throw Error('Elegí un centro alejado del borde.')
 let sx=adaptive?Math.max(1,Math.round(halfWidth/12)):step,sy=adaptive?Math.max(1,Math.round(halfHeight/12)):step
 for(let j=-halfHeight;j<=halfHeight;j+=sy)for(let i=-halfWidth;i<=halfWidth;i+=sx){
 if(adaptive&&(i/halfWidth)**2+(j/halfHeight)**2>1)continue
 let k=4*(j*w+i);offset.push(k);let a=value(data,4*(y*w+x)+k);ref.push(a);mean+=a}
 mean/=ref.length
 let contrast=Math.sqrt(ref.reduce((s,a)=>s+(a-mean)**2,0)/ref.length)
 if(contrast<7)throw Error('Falta contraste en el centro. Probá con mejor luz o una marca visible en el extremo de la barra.')
 let dx=0,dy=0
 // Keep a separate reference for each height of the lift.
 const samples=new Map(), originY=y, bin=Math.max(6,Math.round(r*.19))
 const level=b=>Math.round((b-originY)/bin)
 samples.set(0,ref.slice())
 let previous=ref.slice(),lost=0
 return d=>{
 let best=Infinity,bx=x,by=y,limit=Math.max(8,Math.ceil(r*.39)),stride=Math.max(1,Math.floor(limit/13))
 const anchor=samples.get(level(y+dy))
 function test(a,b){
 if(a<halfWidth||b<halfHeight||a+halfWidth>=w||b+halfHeight>=h)return
 let k=4*(b*w+a),err=.045*Math.hypot(a-x-dx,b-y-dy)*ref.length
 for(let i=0;i<ref.length;i++){
   let v=value(d,k+offset[i])
   err+=adaptive?Math.abs(v-previous[i])*.65+Math.abs(v-(anchor||previous)[i])*.35:Math.abs(v-ref[i])
   if(err>=best)return
 }
 best=err;bx=a;by=b
 }
 test(x,y)
 for(let j=-limit;j<=limit;j+=stride)for(let i=-limit;i<=limit;i+=stride)test(x+i,y+j)
 let u=bx,z=by
 for(let j=-stride;j<=stride;j++)for(let i=-stride;i<=stride;i++)test(u+i,z+j)
 if(adaptive){
  const patch=offset.map(j=>value(d,4*(by*w+bx)+j))
  const avg=patch.reduce((s,a)=>s+a,0)/patch.length
  const sd=Math.sqrt(patch.reduce((s,a)=>s+(a-avg)**2,0)/patch.length)
  const poor=sd<Math.max(5,contrast*.2)||best/ref.length>Math.max(14,contrast*.65)
  lost=poor?lost+1:0
  if(!poor&&!samples.has(level(by)))samples.set(level(by),patch)
  previous=patch
 }
 if(adaptive?lost>=3||best/ref.length>Math.max(25,contrast):best/ref.length>Math.max(16,contrast*.74))throw Error('Se perdió el centro del disco. Revisá la trayectoria y recalibrá antes de continuar.')
 dx=bx-x;dy=by-y;x=bx;y=by;return {x,y}
 }
}
async function run(preview=false,resumeAt=null){
 if(busy||v.seeking||marks.length!==requiredMarks())return
 unsaved=true
 if(!$('diam').value||!$('diam').checkValidity())return msg('Ingresá un diámetro de 5 a 100 cm.')
 const [cx,cy,r]=center(),[x,y]=resumeAt||[cx,cy]
 if(!resumeAt){
  if(trimStart!=null&&Math.abs(trimStart-v.currentTime)>.001){
   move(trimStart);return
  }
  scale=+$('diam').value/200/r
  start=v.currentTime
  analysisSource=''
  points=[]
 }
 const end=Math.min(start+(preview?1:90),trimEnd??+$('seek').max)
 if(end-start<.3)return msg('Elegí un inicio anterior al fin de la serie.')
 if(!preview)stopCalibration()
 lock(true,preview);halt=false;warning='';remark=false;recovery=null
 window.BARRA_INSIGHTS?.clear()
 $('resume').hidden=true;setResults(false)
 const stats=window.BARRA_LAST_RUN={decoder:'video',tracker:'js',samples:0,decodeWaitMs:0,seekMs:0,pixelsMs:0,trackingMs:0,drawMs:0}
 const began=performance.now()
 let current=v.currentTime
 try{
  const track=tracker(frame(),x,y,r,lift==='Peso muerto'||lift==='Banca')
  points.push({t:start+points.length/30,x,y,lost:!!resumeAt})
  stats.decoder=await BARRA_SAMPLING.sample({
   blob:videoBlob,start,index:points.length,end,stop:()=>halt,
   decode:window.BARRA_VIDEO?.decode && (async (blob,from,to,emit,stop)=>{
    // Wall time outside sample processing, including demux and I/O. Not CPU time.
    const before=performance.now()
    let processing=0
    try{
     await BARRA_VIDEO.decode(blob,from,to,async (...args)=>{
      const t=performance.now()
      try{await emit(...args)}finally{processing+=performance.now()-t}
     },stop)
    }finally{stats.decodeWaitMs=performance.now()-before-processing}
   }),
   async take(source,t){
    current=t
    if(!source){
     const before=performance.now()
     await seek(t)
     stats.seekMs+=performance.now()-before
    if(halt)return
    }
    let now=performance.now()
    const pixels=frame(source||v)
    stats.pixelsMs+=performance.now()-now
    now=performance.now()
    const p={t,...track(pixels)}
    stats.trackingMs+=performance.now()-now
    const engine=source?'webcodecs':'video'
    stats.decoder=stats.samples&&stats.decoder!==engine?'mixed':engine
    analysisSource=!analysisSource||engine===analysisSource?engine:'mixed'
    points.push(p);stats.samples++
    now=performance.now()
    draw(p,source||v)
    stats.drawMs+=performance.now()-now
    updateProgress(Math.round(100*(t-start)/(end-start)))
   }
  })
  if(halt)warning='Análisis detenido. Los datos son parciales.'
  else if(!preview&&end<(trimEnd??v.duration)-.02)warning='Se analizaron los primeros 90 segundos del tramo.'
 }catch(e){
  warning=fmt(current)+' s · '+(e?.message||'No se pudo leer un cuadro.')
  if(!halt&&!preview&&points.length){
   recovery=start+points.length/30
   points.at(-1).lost=true
   points.at(-1).lossTime=recovery
   $('resume').hidden=false
  }
 }
 stats.elapsedMs=performance.now()-began
 if(halt){
  current=points.at(-1)?.t??start
  if(points.length<2)points=[]
  warning='Análisis detenido. Los datos son parciales.'
 }
 // Restore the review cursor just once instead of seeking for each sample.
 if(!preview&&Math.abs(current-v.currentTime)>.001){
  try{await seek(current)}catch{warning||='No se pudo leer el cuadro.'}
 }
 if(preview){
  points=[]
  try{if(Math.abs(v.currentTime-start)>.001)await seek(start)}catch{warning='No se pudo volver al inicio.'}
  msg(warning||'Vista previa lista. Revisá el diámetro.')
 }else msg(points.length>=2&&$('breakdown')?'':warning||'Análisis completo.')
 lock(false)
 draw()
 if(points.length>=2){
  calculate()
  if($('breakdown')&&!$('out').hidden){
   $('out').focus({preventScroll:true})
   $('out').scrollIntoView({block:'start'})
  }
 }
}
$('preview').onclick=()=>run(true)
$('run').onclick=()=>run()
// La confirmación forma parte del botón. Un iframe de otro origen puede
// bloquear window.confirm, lo que impediría analizar cualquier video real.
function showDiameter(){
 const d=$('diam')
 $('run').textContent=d.value&&d.checkValidity()?tr('Confirmar ')+d.value+tr(' cm y analizar'):tr('Analizar serie')
}
$('diam').oninput=showDiameter
$('diam').onchange=()=>{showDiameter();if(points.length>=2&&$('diam').checkValidity()&&+$('diam').value){scale=+$('diam').value/200/center()[2];calculate()}}
function detect(P,s,min,requireDescent=false,bench=min===.08&&!requireDescent,deadlift=false){
 const H=P.map(p=>(P[0].y-p.y)*s),A=H.map((a,i)=>(2*a+(H[i-1]??a)+(H[i+1]??a))/4)
 if(deadlift)return detectDeadlift(P,s,min,H,A)
 if(bench)return detectBench(P,s,min,H,A)
 let bottom=0,top=0,result=[],lastTop=0
 function finish(){
 if(A[top]-A[bottom]<min)return
 if(requireDescent){
  let high=A[lastTop]
  for(let k=lastTop;k<=bottom;k++)high=Math.max(high,A[k])
  if(high-A[bottom]<Math.max(.08,.45*(A[top]-A[bottom])))return
 }
 let a=bottom,b=top
 while(a+1<b&&A[a+1]-A[bottom]<.0015)a++
 while(b-1>a&&A[top]-A[b-1]<.0015)b--
 // Ignore small rebounds at lockout and subsequent sway.
 if(requireDescent){
  for(let k=a+1;k<b;k++){
   if(A[top]-A[k]<.02&&A[k]>=A[k-1]&&A[k]>=A[k+1]){b=k;break}
  }
 }
 let duration=P[b].t-P[a].t,dist=A[b]-A[a],peak=0
 if(duration<.16||dist/duration>3)return
 for(let i=a;i<=b-3;i++)peak=Math.max(peak,(A[i+3]-A[i])/(P[i+3].t-P[i].t))
 const r={a,b,mean:dist/duration,peak,dist,duration,t:P[a].t}
 // En ¾ la bajada también determina si se acepta la repetición.
 const from=requireDescent?(result.length?lastTop+1:0):bottom
 const loss=trackingLoss(P,from,top)
 if(loss)r.reason=loss
 lastTop=top;result.push(r)
 }
 for(let i=1;i<A.length;i++){
 if(A[i]>A[top])top=i
 if(A[i]<A[bottom]||A[top]-A[i]>.035){finish();bottom=top=i}
 }
 finish();return result
}
function trackingLoss(P,from,to){
 for(let i=from;i<=to;i++){
  const p=P[i]
  if(p.lost)return 'Pérdida de seguimiento · '+(p.lossTime??p.t).toFixed(2)+' s'
 }
}
function measure(P,s,a,b){
 const duration=P[b].t-P[a].t,dist=(P[a].y-P[b].y)*s
 let peak=0
 for(let i=a;i+3<=b;i++)peak=Math.max(peak,(P[i].y-P[i+3].y)*s/(P[i+3].t-P[i].t))
 return {a,b,mean:dist/duration,peak,dist,duration,t:P[a].t}
}
function detectDeadlift(P,s,min,H,A){
 const result=[]
 // Calibrar con el disco en el suelo. El desplazamiento horizontal no
 // inicia la medición. Separar el umbral de arranque del de regreso.
 let floor=H[0],reset=0,a=null,top=0
 for(let i=1;i<A.length;i++){
  if(a===null){
   if(A[i]-floor<.04){
    if(H[i]-floor<.02){
     // Absorber el rebote y pequeñas variaciones de la posición de apoyo.
     const recent=H.slice(Math.max(reset,i-11),i+1).sort((x,y)=>x-y)
     floor=recent[Math.floor((recent.length-1)/4)]
    }
    continue
   }
   a=i-1
   while(a>reset&&A[a]-floor>.005)a--
   // Recuperar el último cuadro en reposo antes del despegue.
   while(a>reset&&H[a]>H[a-1])a--
   top=i
  }
  if(H[i]>H[top])top=i
  // Una pausa a mitad del recorrido sigue siendo el mismo intento.
  if(Math.min(A[i],H[i])-floor>.025&&i<P.length-1)continue
  if(H[top]-H[a]>=min){
   const b=top
   const r=measure(P,s,a,b)
   if(r.duration>=.16&&r.mean<=3){
    // La estabilidad del disco es un indicio de bloqueo. Hace falta
    // sostenerlo 250 ms cerca del máximo para contar automáticamente.
    let held=false,high=H[a],reversed=false,holdStart=b
    for(let k=a+1;k<b;k++){
     if(high-H[k]>.05)reversed=true
     high=Math.max(high,H[k])
    }
    for(let k=b;k<=i;k++){
     if(H[k]<H[b]-.018)holdStart=k+1
     else if(P[k].t-P[holdStart].t>=.25){held=true;break}
    }
    const reasons=[]
    if(!held)reasons.push('Bloqueo dudoso')
    if(reversed)reasons.push('Reversión durante la subida')
    const loss=trackingLoss(P,a,i)
    if(loss)reasons.push(loss)
    if(reasons.length)r.reason=reasons.join(' · ')
    result.push(r)
   }
  }
  a=null
  reset=i
  floor=H[i]
 }
 return result
}
function detectBench(P,s,min,H,A){
 const result=[]
 // Una subida corta puede revertirse antes de alcanzar los 8 cm.
 // Se sigue desde los 4 cm, pero sólo un empuje completo puede contar.
 const candidateMin=.04,lockoutTolerance=.005
 let high=0,low=0,top=0,press=false,reversed=false,setup=null,phaseStart=0
 for(let i=1;i<A.length;i++){
  if(!press){
   // Actualizar la altura de referencia incluso tras un despegue corto.
   if(A[i]>=A[high]&&A[high]-A[low]<min-.005&&A[i]-A[low]<min-.005)high=i
   if(A[i]<=A[low])low=i
   const threshold=A[high]-A[low]>=min-.005?candidateMin:min
   if(A[i]-A[low]<threshold-.005)continue
   press=true
   top=i
  }
  if(A[i]>A[top])top=i
  const descent=A[high]-A[low]>=min-.005
  const falling=A[top]-A[i]>.035
  // Esperar 100 ms de estabilidad, salvo si ya empezó otra bajada.
  // La estabilidad depende del rango de alturas en 100 ms. Una deriva
  // leve puede crear un máximo nuevo en cada muestra hasta el rack.
  const windowStart=i-3
  const heights=H.slice(Math.max(0,windowStart),i+1)
  const stable=windowStart>low&&Math.max(...heights)-Math.min(...heights)<=.002
   &&Math.abs(A[top]-H[windowStart])<lockoutTolerance
  if(!stable&&!falling&&i<A.length-1)continue

  // La media móvil desplaza los extremos. Medir en la señal original,
  // desde el último cuadro en el pecho hasta el primero en el bloqueo.
  let a=low,b=stable?windowStart:top
  for(let k=Math.max(0,low-1);k<=low+1;k++)if(H[k]<=H[a])a=k
  if(!stable)for(let k=Math.max(a+1,top-1);k<=Math.min(i,top+1);k++)if(H[k]>H[b])b=k
  const chest=H[a],lockout=H[b]
  // Una pausa por debajo de la altura previa al descenso no es bloqueo.
  // Comparar en la señal original también si la próxima bajada es inmediata.
  const reached=!descent||lockout>=H[high]-lockoutTolerance
  if(falling&&!reached)reversed=true
  const complete=reached&&(stable||falling)
  // Cuando vuelve hacia el pecho tras un empuje casi completo,
  // revisar el bloqueo dudoso por separado de la siguiente repetición.
  const returnToChest=falling&&descent&&!reached&&lockout-chest>=min
   &&lockout-chest>=.85*(H[high]-chest)&&A[i]-chest<=.25*(lockout-chest)
  if(!complete&&!returnToChest&&i<A.length-1)continue

  while(a+1<b&&H[a+1]-chest<.0015)a++
  while(b>a+1&&lockout-H[b-1]<.0015)b--
  const r=measure(P,s,a,b)
  const reasons=[]
  if(!descent)reasons.push('Sin descenso previo · posible despegue')
  if(reversed)reasons.push('Reversión durante el empuje')
  if(!complete)reasons.push('Incompleta · sin bloqueo')
  const loss=trackingLoss(P,phaseStart,i)
  if(loss)reasons.push(loss)
  const shortAttempt=descent&&!complete&&r.dist>=candidateMin
  if((r.dist>=min||shortAttempt)&&r.duration>=.16&&r.mean<=3){
   if(reasons.length)r.reason=reasons.join(' · ')
   // Una subida inicial corta seguida de una bajada mucho mayor es preparación.
   if(descent&&setup&&setup.dist<.6*r.dist)result.pop()
   setup=!descent&&!result.length?r:null
   result.push(r)
  }
  // Una subida dudosa no debe bajar la referencia para el próximo bloqueo.
  if(!returnToChest)high=b
  phaseStart=i+1
  low=i
  press=reversed=false
 }
 return result
}
let original=[],selected=null,playId=0
function calculate(){
 all=[] // Nueva identidad de análisis, incluso si las mediciones son iguales.
 original=detect(points,scale,lift==='Banca'?.08:.14,rearView,lift==='Banca',lift==='Peso muerto')
 restoreReps()
}
function restoreReps(){
 closeReview()
 all.splice(0,all.length,...original) // Restaurar no crea otra serie guardable.
 updateReview()
}
function updateReview(){
 unsaved=true
 reps=all.filter(r=>!r.reason&&!r.excluded)
 render()
}
function closeReview(){
 playId++
 selected=null
 $('review').hidden=true
}
function tr(value){return globalThis.BARRA_I18N?.t(value)??value}
function reasonText(reason){
 return reason.split(' · ').map(tr).join(' · ')
}
function showReview(){
 const r=selected,i=all.indexOf(r)
 $('review').hidden=false
 $('interval').textContent=tr('Tramo ')+(i+1)+' · '+fmt(r.t)+' – '+fmt(points[r.b].t)+' s'
 $('reason').textContent=r.excluded?tr('Excluida'):reasonText(r.reason||'Confirmada')
 $('include').hidden=!r.reason&&!r.excluded
 $('include').textContent=r.excluded?tr('Restaurar'):tr('Confirmar')
 $('exclude').hidden=!!r.excluded
 $('merge').disabled=i===all.length-1
 $('aPrev').disabled=r.a<=(all[i-1]?.b??0)
 $('bNext').disabled=r.b>=(all[i+1]?.a??points.length-1)
 $('aNext').disabled=$('bPrev').disabled=r.b-r.a<=3
}
async function playRep(r){
 remark=false
 selected=r
 showReview()
 $('scene').scrollIntoView({block:'start'})
 const id=++playId
 for(let i=r.a;i<=r.b&&id===playId;i++){
  try{await seek(points[i].t)}catch{if(id===playId)msg('No se pudo leer el cuadro.');return}
  await new Promise(done=>setTimeout(done,1000/30))
 }
}
function reviewLocked(){
 if(!globalThis.BARRA_REVIEW_LOCKED?.())return false
 msg('Esta serie ya se envió a guardar. Revisá el historial o iniciá otro análisis.')
 return true
}
function replaceRep(r,items,count=1){
 if(reviewLocked())return
 playId++
 all.splice(all.indexOf(r),count,...items)
 if(selected===r)selected=items[0]
 if(selected)showReview()
 updateReview()
 return true
}
function manual(a,b){
 return {...measure(points,scale,a,b),reason:'Edición manual · revisá los límites'}
}
function adjust(edge,step){
 const r=selected,a=r.a+(edge==='a'?step:0),b=r.b+(edge==='b'?step:0)
 if(replaceRep(r,[manual(a,b)]))move(points[selected[edge]].t)
}
$('aPrev').onclick=()=>adjust('a',-1)
$('aNext').onclick=()=>adjust('a',1)
$('bPrev').onclick=()=>adjust('b',-1)
$('bNext').onclick=()=>adjust('b',1)
$('playRep').onclick=()=>playRep(selected)
$('closeRep').onclick=closeReview
$('include').onclick=()=>{
 const r=selected
 if(!r.excluded&&r.dist<=0)return msg('El tramo debe terminar más arriba del inicio.')
 replaceRep(r,[{...r,excluded:false,reason:r.excluded?r.reason:null}])
}
$('exclude').onclick=()=>replaceRep(selected,[{...selected,excluded:true}])
$('merge').onclick=()=>replaceRep(selected,[manual(selected.a,all[all.indexOf(selected)+1].b)],2)
$('split').onclick=()=>{
 const r=selected,k=Math.round((v.currentTime-points[0].t)*30)
 if(k-r.a<3||r.b-k<3)return msg('Elegí un cuadro interior con al menos 0,1 s a cada lado.')
 replaceRep(r,[manual(r.a,k),manual(k,r.b)])
}
function fmt(x){return x==null?'—':x.toFixed(2).replace('.',globalThis.BARRA_I18N?.decimal??',')}
// Standalone review reuses the live canvas, timeline and load field. Keep the
// video decoder mounted throughout, including while returning to calibration.
function setResults(visible){
 const out=$('out'),work=$('work')
 out.hidden=!visible
 if(!$('seriesData')||visible===(work.parentElement===out))return
 const heading=work.querySelector('.videoHeading')
 if(visible){
  $('seriesData').before(work)
  $('timeline').after(heading,$('views'))
  $('effort').prepend($('loadField'))
 }else{
  $('resultsPage').before(work)
  work.prepend(heading,$('views'))
  $('measure').append($('loadField'))
  $('adjustVideo').setAttribute('aria-expanded','false')
 }
}
if($('adjustVideo'))$('adjustVideo').onclick=e=>{
 const button=e.currentTarget
 button.setAttribute('aria-expanded',String(button.getAttribute('aria-expanded')!=='true'))
}
function render(notify=true){
 setResults(true);$('title').textContent=tr(lift)+(rearView?tr(' · ¾ trasero'):'')+' · '+reps.length+(globalThis.BARRA_I18N?.language==='en'?(reps.length===1?' rep':' reps'):' rep.')
 $('rows').replaceChildren()
 const m=metrics(reps,configValues())
 const labels=$('seriesData')?Array.from($('rows').closest('table').tHead.rows[0].cells,
  th=>Array.from(th.childNodes,n=>n.textContent).filter(Boolean).join(' ')):[]
 all.forEach(r=>{
  const i=reps.indexOf(r),row=$('rows').insertRow()
  const status=r.excluded?tr('Excluida'):r.reason?tr('Revisar'):i+1
  const values=[status,fmt(r.mean),...(i<0?['—','—','—']:extra(m,i)),fmt(r.peak),fmt(r.dist*100),fmt(r.duration),fmt(r.t)]
  for(const x of values)row.insertCell().textContent=x
  if($('breakdown')){
   for(let j=1;j<labels.length-1;j++)row.cells[j].dataset.label=labels[j]
   const replay=document.createElement('button')
   replay.className='plain replay'
   replay.innerHTML=icon(actionIcons.play)
   replay.append(status)
   replay.setAttribute('aria-label',tr('Reproducir')+' · '+status+' · '+fmt(r.mean)+' m/s')
   row.cells[0].replaceChildren(replay)
  }
  row.style.cursor='pointer'
  row.onclick=()=>playRep(r)
  const b=document.createElement('button')
  b.textContent=r.excluded?tr('Restaurar'):r.reason?tr('Revisar'):tr('Excluir')
  b.title=r.excluded?tr('Restaurar repetición'):reasonText(r.reason||'Excluir repetición')
  b.className='plain'
  b.onclick=e=>{
   e.stopPropagation()
   if(r.reason&&!r.excluded)return playRep(r)
   replaceRep(r,[{...r,excluded:!r.excluded}])
  }
  row.insertCell().append(b)
 })
 showMetrics(m)
 updateLinkedSet()
 window.BARRA_INSIGHTS?.render()
 const pending=all.some(r=>r.reason&&!r.excluded)
 const note=!all.length?tr('No se detectaron subidas suficientes. Revisá la escala y el encuadre.'):
  pending?tr('Los tramos en naranja quedan fuera del guardado y del CSV. Revisalos antes de guardar.'):''
 $('note').textContent=[messageText(warning),note].filter(Boolean).join(' ')
 $('csv').disabled=!reps.length;$('restore').hidden=all.length===original.length&&all.every((r,i)=>r===original[i])
 if($('breakdown')){
  $('simulated').hidden=!example
  $('edit').textContent=tr(m.goal||m.limit?'Editar objetivos':'Definir objetivos')
  $('goalKey').hidden=!m.goal || !m.n
  $('goalKey').textContent=m.goal?tr('Objetivo')+' '+fmt(m.goal)+' m/s ('+m.hit+tr(' de ')+m.n+')':''
  if(pending)$('breakdown').open=true
 }
 let c=$('chart'),w=c.width=(c.clientWidth||$('out').clientWidth||$('bars').clientWidth)*2,h=c.height=320,g=c.getContext('2d')
 let heights=points.map(p=>100*scale*(points[0].y-p.y)),lo=Math.floor(Math.min(...heights)),hi=Math.max(lo+1,Math.ceil(Math.max(...heights)))
 let Y=z=>30+(hi-z)/(hi-lo)*245,X=i=>78+i*(w-100)/(points.length-1)
 g.font='24px Arial';g.fillStyle='#bbb';g.strokeStyle='#393c40'
 for(let y of [lo,(lo+hi)/2,hi]){g.fillText(Math.round(y),0,Y(y)+7);g.beginPath();g.moveTo(78,Y(y));g.lineTo(w,Y(y));g.stroke()}
 function line(a,b,color){g.strokeStyle=color;g.lineWidth=5;g.beginPath();for(let i=a;i<=b;i++)g.lineTo(X(i),Y(heights[i]));g.stroke()}
 line(0,points.length-1,'#8d9298');for(const r of all)line(r.a,r.b,r.excluded?'#666':r.reason?'#ffb599':lime)
 c.onclick=e=>{
  const x=e.offsetX*w/c.clientWidth
  const r=all.find(r=>X(r.a)-5<=x&&x<=X(r.b)+5)
  if(r)playRep(r)
 }
  if(!notify)return
  /* El embed se entera cuando hay un resultado para revisar (lifecycle #1).
     Si ya no quedan reps (excluidas o recalibradas), se invalida el preview. */
  if(window.BARRA_ONRESULT&&reps.length)window.BARRA_ONRESULT({reps:reps.length})
  else if(window.BARRA_ONWORK)window.BARRA_ONWORK()
 }
$('restore').onclick=()=>{if(!reviewLocked())restoreReps()}
$('csv').onclick=()=>{
 unsaved=false
 let a=document.createElement('a');a.download='Barra-'+tr(lift)+'.csv'
 let data=exportData()
 a.href=URL.createObjectURL(new Blob(['\ufeff'+data.join('\r\n')],{type:'text/csv'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
/* Snapshot inmutable de la serie revisada para el embed (mismas fórmulas que
   el CSV, sin redondear). Lives en snapshot.js; acá se une con el estado vivo. */
window.BARRA_HAS_REPS=()=>reps.length>0
window.BARRA_SNAPSHOT=()=>window.BARRA_SNAPSHOT_MODULE.buildSnapshot(reps,configValues(),
  {lift:({'Sentadilla':'squat','Banca':'bench_press','Peso muerto':'deadlift'})[lift]||'squat',view:rearView?'rear_three_quarter':'side',rearView,diamCm:Number($('diam').value),example,warning})
/* Exportar o guardar los resultados no quita el video ni la revisión abierta. */
function hasVideoWork(){return unsaved||busy||v.hasAttribute('src')}
/* pwa.js pospone las actualizaciones mientras haya trabajo o una autorización abierta. */
window.BARRA_BUSY=()=>busy
window.BARRA_UNSAVED_WORK=()=>hasVideoWork()||hevyPanel?.isAuthorizing()===true
window.BARRA_MARK_SAVED=()=>{unsaved=false}
window.BARRA_MARK_DIRTY=()=>{unsaved=true}

// El selector comparte con el análisis el movimiento, la carga y el conteo.
// No se guarda el identificador del entrenamiento, ejercicio o serie.
function updateLinkedSet(){
 const line=$('linkedComparison')
 if(!line)return
 line.hidden=!linkedSet
 if(!linkedSet){line.textContent='';return}
 const confirmed=reps.length,doubtful=all.filter(r=>r.reason&&!r.excluded).length
 const recorded=linkedSet.reps
 const countLabel=(n,one,many)=>(n??'—')+' '+tr(n===1?one:many)
 line.textContent=[hevyPanel.isDemo()?tr('Prueba'):'Hevy',
  countLabel(recorded,'registrada','registradas'),
  countLabel(confirmed,'confirmada','confirmadas'),
  countLabel(doubtful,'dudosa','dudosas')].join(' · ')
 hevyPanel.update({confirmed,doubtful})
}
if(window.BarraHevy&&$('hevy')){
 hevyPanel=window.BarraHevy.mount({
  activeLift:()=>lift,
  keepWork:hasVideoWork,
  onSelect({lift:next,kg,reps}){
   if(busy)return false
   if(next!==lift&&!example&&!$('work').hidden&&points.length>=2){
    if(!confirm(tr('¿Cerrar el video actual para analizar otro ejercicio? Se perderán los ajustes sin guardar.')))return 'cancelled'
    resetVideo()
   }
   selectLift(next,true)
   linkedSet={reps,previousKg:$('work').hidden?'':$('kg').value}
   $('kg').value=kg??''
   if(points.length>=2)render()
   return true
  },
  onClear(){
   if(!linkedSet)return
   $('kg').value=linkedSet.previousKg
   linkedSet=null
   if(busy)updateActiveLift()
   if(!busy&&points.length>=2)render()
   else{
    // El análisis puede estar oculto tras cambiar de clip o recalibrar.
    updateLinkedSet()
    for(const id of ['rows','stats','extraStats'])$(id).replaceChildren()
   }
  },
  onDemo(){
   if(busy||!linkedSet||!hevyPanel.isDemo())return false
   if(!$('work').hidden&&!example&&!confirm(tr('¿Reemplazar el video actual por el ejemplo de este ejercicio?')))return false
   loadVideo()
   return true
  }
 })
 // vbt.js binds the profile after app.js has finished loading.
 if(hevyPanel.isDemo())window.addEventListener('DOMContentLoaded',()=>{
  if(hevyPanel.isDemo()&&hevyPanel.demoLift)selectLift(hevyPanel.demoLift,true)
 },{once:true})
}

window.BARRA_I18N?.onChange(()=>{
 $('tips').querySelector('b').textContent=tr(rearView?'Filmá a ¾ trasero':'Filmá de perfil')
 updateCalibrationButton()
 if(example)$('fileName').textContent=demoTitle()
 if($('error').textContent)$('error').textContent=tr('No se pudo abrir el video. Probá exportarlo como MP4 con H.264.')
 if(busy && $('progress'))updateActiveLift()
 else msg(currentMessage)
 showDiameter()
 if(v.readyState)showRange()
 if(!$('out').hidden)render(false)
 if(selected)showReview()
})

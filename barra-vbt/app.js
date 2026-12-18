const $=id=>document.getElementById(id), canvas=$('screen'),ctx=canvas.getContext('2d',{willReadFrequently:true}),v=$('v'),lime='#c2fa51'
const icon=d=>'<svg viewBox="0 0 28 28"><path d="'+d+'"/></svg>'
let lift='Sentadilla'
;['Sentadilla','Banca','Peso muerto'].forEach((n,i)=>{
 let b=document.createElement('button')
 b.innerHTML=icon(['M3 8h22M6 5v6m16-6v6M14 5a2 2 0 1 0-.1 0M10 8l-2 5 5 4-6 2-2 6m8-8 7 2 2 6M18 8l2 5-7 4','M2 19h23M5 19v6m17-6v6M4 15a2 2 0 1 0 .1 0M8 16h11l6 7M11 16V6M5 6h13M7 3v6m9-6v6','M19 7a2.5 2.5 0 1 0-.1 0M16 9l-8 5 5 4-2 7m5-16 1 11M3 20h22M6 17v6m16-6v6'][i])+n
 b.onclick=()=>{if(busy)return;if(rearView&&n!=="Sentadilla")setView(false);lift=n;$("views").hidden=i!==0;loadProfile();for(let t of $('tabs').children)t.classList.toggle('sel',t===b);if(points.length)calculate()}
 if(!i)b.className='sel';$('tabs').append(b)
})
;[['M3 7h15v14H3zM18 12l7-4v12l-7-4','Filmá de perfil','Cámara fija y disco completo a la vista.'],['M3 11V4h7m8 0h7v7M3 17v7h7m8 0h7v-7M14 8v12M8 14h12','Calibrá el disco','Marcá sus bordes y confirmá el diámetro.'],['M4 4v20h21M9 18v-5m6 5V7m6 11V10','Revisá la serie','Compará las subidas y exportá los datos.']].forEach(([d,a,b])=>$('tips').innerHTML+='<div class=row>'+icon(d)+'<div><b>'+a+'</b><small>'+b+'</small></div></div>')
let art='<defs><pattern id="grid" width="25" height="25" patternUnits="userSpaceOnUse"><path d="M25 0H0V25" stroke="#535e46" opacity=".4"/></pattern><linearGradient id="metal" x2="0" y2="1"><stop stop-color="#222724"/><stop offset=".32" stop-color="#87927d"/><stop offset=".36" stop-color="#444b40"/><stop offset=".8" stop-color="#181b18"/></linearGradient></defs><rect width="550" height="330" fill="url(#grid)" stroke="none"/><g transform="translate(253 149) rotate(-21)" stroke="#89947e" stroke-width="1">'
function cylinder(x,w,r,c,face){
 art+='<path fill="'+c+'" d="M'+x+' '+(-r)+'a'+r*.61+' '+r+' 0 0 0 0 '+2*r+'h'+w+'v-'+2*r+'Z"/><ellipse cx="'+(x+w)+'" rx="'+r*.61+'" ry="'+r+'" fill="'+face+'"/>'
}
cylinder(-298,232,11,'url(#metal)','#252924')
for(let x of [-80,-41,-2]){
 cylinder(x,33,116,'url(#metal)','#222623')
 for(let r of [111,101,97,62,57,35])art+='<ellipse cx="'+(x+33)+'" rx="'+r*.61+'" ry="'+r+'" stroke="'+(r==101?lime:'#596151')+'"/>'
}
cylinder(31,20,28,'url(#metal)','#494f45');cylinder(51,141,20,'url(#metal)','#222622')
for(let j=56;j<190;j+=4)art+='<path stroke="#0c110b" opacity=".45" d="M'+j+' -20a12 20 0 0 0 0 40"/>'
$('art').innerHTML=art+'</g><g stroke="'+lime+'" stroke-width="1.5"><circle cx="432" cy="80" r="26"/><path d="M422 80h20m-10-10v20M432 112v154" stroke-dasharray="4 5"/><path d="M80 82V245m-6-155 6-8 6 8m-12 147 6 8 6-8"/></g>'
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
 $('tips').querySelector('b').textContent=value?'Filmá a ¾ trasero':'Filmá de perfil'
 loadProfile()
 if(!$('work').hidden&&v.readyState>=2){
  if(example){loadVideo();return}
  let t=points.length?start:v.currentTime
  resetMarks();v.currentTime=t
 }
}
$('side').onclick=()=>setView(false)
$('rear').onclick=()=>setView(true)
function paint(){
 let w=canvas.width,h=canvas.height
 if(example&&rearView){
  ctx.fillStyle='#171c1e';ctx.fillRect(0,0,w,h)
  ctx.drawImage(v,w*.15,0,w*.70,h)
 }else ctx.drawImage(v,0,0,w,h)
}
const msg=t=>$('msg').textContent=t
function loadVideo(f){
 if(busy)return
 if(url)URL.revokeObjectURL(url)
 example=!f;unsaved=true;$('rpe').value='';$('saved').textContent='';$('error').textContent='';$('fileName').textContent=f?f.name:'Ejemplo simulado · 2 repeticiones'
 $('kg').value='';$('diam').value=45
 v.src=f?(url=URL.createObjectURL(f)):(self.BARRA_DEMO_BASE||'')+'demo.mp4'
 /* El embed re-aplica su configuración autoritativa tras limpiar kg/diam. */
 if(window.BARRA_ONWORK)window.BARRA_ONWORK()
 if(window.BARRA_EMBED_REAPPLY)window.BARRA_EMBED_REAPPLY()
}
$('demo').onclick=()=>loadVideo()
$('file').onchange=e=>{if(e.target.files.length)loadVideo(e.target.files[0]);e.target.value=''}
$('drop').ondragover=e=>e.preventDefault()
$('drop').ondrop=e=>{e.preventDefault();if(e.dataTransfer.files.length)loadVideo(e.dataTransfer.files[0])}
v.onerror=()=>{$('error').textContent='No se pudo abrir el video. Probá exportarlo como MP4 con H.264.'}
v.onloadeddata=()=>{
 if(!isFinite(v.duration)||!v.duration)return v.onerror()
 let k=Math.min(1,900/Math.max(v.videoWidth,v.videoHeight))
 canvas.width=Math.round(k*v.videoWidth);canvas.height=Math.round(k*v.videoHeight)
 $('seek').max=Math.max(0,v.duration-.01);$('work').hidden=false;$('drop').hidden=true;$('tips').hidden=true
 resetMarks()
 if(example){$('fileName').textContent='Ejemplo simulado · '+viewName()+' · 2 repeticiones';marks=[[320,16],[320,196]];if(rearView)marks.push([383,106]);draw();run()}
}
function resetVideo(){
 unsaved=false
 v.removeAttribute('src');v.load();$('work').hidden=$('out').hidden=true;$('drop').hidden=$('tips').hidden=false;points=[];reps=[];all=[];if(url)URL.revokeObjectURL(url);url=null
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
function resetMarks(){unsaved=true;marks=[];points=[];reps=[];all=[];$('out').hidden=true;if(window.BARRA_ONWORK)window.BARRA_ONWORK();if(window.BARRA_ONPHASE)window.BARRA_ONPHASE('idle');msg(rearView?'Ubicate de pie después de salir del rack y antes de bajar. Tocá el punto más alto del disco grande visible.':'Elegí el inicio de la serie y tocá el borde superior del disco.');draw()}
$('clear').onclick=resetMarks
function center(){let [[a,b],[c,d]]=marks;return [(a+c)/2,(b+d)/2,rearView?(d-b)/2:Math.hypot(c-a,d-b)/2]}
function draw(p){
 paint()
 $('seek').value=v.currentTime;$('time').textContent=v.currentTime.toFixed(2)+' s'
 $('run').disabled=busy||marks.length!==requiredMarks()||!!points.length
 if(!marks.length)return
 ctx.lineWidth=2;ctx.strokeStyle=lime;ctx.fillStyle=lime
 if(marks.length===1){ctx.beginPath();ctx.arc(...marks[0],5,0,7);ctx.fill();return}
 let [x,y,r]=center()
 if(!p&&points.length)p=points.reduce((a,b)=>Math.abs(a.t-v.currentTime)<Math.abs(b.t-v.currentTime)?a:b)
 if(p){x=p.x;y=p.y;ctx.beginPath();for(let a of points)if(a.t<=p.t)ctx.lineTo(a.x,a.y);ctx.stroke()}
 ctx.beginPath();if(rearView){
  if(marks.length===2){ctx.moveTo(x,y-r);ctx.lineTo(x,y+r);ctx.moveTo(x-r,y);ctx.lineTo(x+r,y)}
  else ctx.ellipse(x,y,Math.abs(marks[2][0]-center()[0]),r,0,0,Math.PI*2)
 }else ctx.arc(x,y,r,0,7)
 ctx.stroke();ctx.beginPath();ctx.moveTo(x-10,y);ctx.lineTo(x+10,y);ctx.moveTo(x,y-10);ctx.lineTo(x,y+10);ctx.stroke()
}
canvas.onclick=e=>{
 if(busy||points.length||v.seeking)return
 let b=canvas.getBoundingClientRect()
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
 msg(marks.length===1?'Ahora tocá el borde inferior del mismo disco.':'Verificá el círculo y el diámetro. Si hace falta, volvé a marcar.')
 draw()
}
function move(t){if(!points.length)resetMarks();v.currentTime=Math.min(+$('seek').max,Math.max(0,t))}
$('seek').oninput=e=>move(+e.target.value)
$('back').onclick=()=>move(v.currentTime-1/30)
$('next').onclick=()=>move(v.currentTime+1/30)
v.onseeked=()=>{if(!busy)draw()}
function seek(t){return new Promise((ok,fail)=>{
 let done=()=>{clearTimeout(timer);ok()},timer=setTimeout(()=>{v.removeEventListener('seeked',done);fail()},6000)
 v.addEventListener('seeked',done,{once:true});v.currentTime=t
})}
function lock(on){
 busy=on;$('rear').disabled=$('side').disabled=on;for(let id of ['clear','reset','seek','back','next','diam'])$(id).disabled=on
 $('stop').hidden=!on;$('run').hidden=on
 if(window.BARRA_ONPHASE)window.BARRA_ONPHASE(on?'analyzing':'phase-done')
}
$('stop').onclick=()=>halt=true
function frame(){
 paint()
 return ctx.getImageData(0,0,canvas.width,canvas.height).data
}
function tracker(data,x,y,r){
 let rx=rearView?Math.abs(marks[2][0]-x):r
 let w=canvas.width,h=canvas.height,size=Math.max(6,Math.round(r*.36)),step=Math.ceil(size/11),offset=[],ref=[],mean=0
 let halfWidth=size,halfHeight=size
 if(rearView){halfWidth=Math.round(rx*.88);halfHeight=Math.round(r*.88)}
 function value(d,k){return (d[k]+2*d[k+1]+d[k+2])/4}
 x=Math.round(x);y=Math.round(y)
 if(x<halfWidth||y<halfHeight||x+halfWidth>=w||y+halfHeight>=h)throw Error('Elegí un centro alejado del borde.')
 let sx=rearView?Math.max(1,Math.round(halfWidth/12)):step,sy=rearView?Math.max(1,Math.round(halfHeight/12)):step
 for(let j=-halfHeight;j<=halfHeight;j+=sy)for(let i=-halfWidth;i<=halfWidth;i+=sx){
 if(rearView&&(i/halfWidth)**2+(j/halfHeight)**2>1)continue
 let k=4*(j*w+i);offset.push(k);let a=value(data,4*(y*w+x)+k);ref.push(a);mean+=a}
 mean/=ref.length
 let contrast=Math.sqrt(ref.reduce((s,a)=>s+(a-mean)**2,0)/ref.length)
 if(contrast<7)throw Error('Falta contraste en el centro. Probá con mejor luz o una marca visible en el extremo de la barra.')
 let dx=0,dy=0
 // Keep a separate reference for each part of the descent.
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
   err+=rearView?Math.abs(v-previous[i])*.65+Math.abs(v-(anchor||previous)[i])*.35:Math.abs(v-ref[i])
   if(err>=best)return
 }
 best=err;bx=a;by=b
 }
 test(x,y)
 for(let j=-limit;j<=limit;j+=stride)for(let i=-limit;i<=limit;i+=stride)test(x+i,y+j)
 let u=bx,z=by
 for(let j=-stride;j<=stride;j++)for(let i=-stride;i<=stride;i++)test(u+i,z+j)
 if(rearView){
  const patch=offset.map(j=>value(d,4*(by*w+bx)+j))
  const avg=patch.reduce((s,a)=>s+a,0)/patch.length
  const sd=Math.sqrt(patch.reduce((s,a)=>s+(a-avg)**2,0)/patch.length)
  const poor=sd<Math.max(5,contrast*.2)||best/ref.length>Math.max(14,contrast*.65)
  lost=poor?lost+1:0
  if(!poor&&!samples.has(level(by)))samples.set(level(by),patch)
  previous=patch
 }
 if(rearView?lost>=3||best/ref.length>Math.max(25,contrast):best/ref.length>Math.max(16,contrast*.74))throw Error('Se perdió el centro del disco. Revisá la trayectoria y recalibrá antes de continuar.')
 dx=bx-x;dy=by-y;x=bx;y=by;return {x,y}
 }
}
async function run(){
 if(busy||v.seeking||marks.length!==requiredMarks())return
 unsaved=true /* un nuevo análisis invalida lo ya guardado/exportado */
 if(!$('diam').value||!$('diam').checkValidity())return msg('Ingresá un diámetro de 5 a 100 cm.')
 let [x,y,r]=center();scale=+$('diam').value/200/r;start=v.currentTime
 let end=Math.min(start+90,v.duration-.01)
 if(end-start<.3)return msg('Elegí un inicio anterior.')
 lock(true);halt=false;warning='';points=[]
 try{
 let track=tracker(frame(),x,y,r);points.push({t:start,x,y})
 for(let n=1;start+n/30<=end&&!halt;n++){
 let t=start+n/30;await seek(t);let p={t,...track(frame())};points.push(p);draw(p)
 msg('Analizando '+Math.round(100*(t-start)/(end-start))+' % · Verificá que la cruz siga el centro.')
 }
 if(halt)warning='Análisis detenido. Los datos son parciales.'
 else if(end<v.duration-.02)warning='Se analizaron los primeros 90 segundos del tramo.'
 }catch(e){warning=e?.message||'No se pudo leer un cuadro. Probá otro formato.'}
 lock(false);if(points.length<6)points=[]
 msg(warning||'Análisis completo. Deslizá el control para revisar el seguimiento.')
 draw();if(points.length)calculate()
}
$('run').onclick=run
$('diam').onchange=()=>{if(points.length&&$('diam').checkValidity()&&+$('diam').value){scale=+$('diam').value/200/center()[2];calculate()}}
function detect(P,s,min,requireDescent=false){
 const H=P.map(p=>(P[0].y-p.y)*s),A=H.map((a,i)=>(2*a+(H[i-1]??a)+(H[i+1]??a))/4)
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
 lastTop=top;result.push({a,b,mean:dist/duration,peak,dist,duration,t:P[a].t})
 }
 for(let i=1;i<A.length;i++){
 if(A[i]>A[top])top=i
 if(A[i]<A[bottom]||A[top]-A[i]>.035){finish();bottom=top=i}
 }
 finish();return result
}
function calculate(){all=detect(points,scale,lift==='Banca'?.08:.14,rearView);reps=all.slice();render()}
function fmt(x){return x==null?'—':x.toFixed(2).replace('.',',')}
function render(){
 $('out').hidden=false;$('title').textContent=lift+(rearView?' · ¾ trasero':'')+' · '+reps.length+' rep.'
 $('rows').replaceChildren()
 const m=metrics(reps,configValues());reps.forEach((r,i)=>{
 let row=$('rows').insertRow()
 for(let x of [i+1,fmt(r.mean),...extra(m,i),fmt(r.peak),fmt(r.dist*100),fmt(r.duration),fmt(r.t)])row.insertCell().textContent=x
 let b=document.createElement('button');b.textContent='×';b.title='Excluir repetición';b.className='plain';b.onclick=()=>{unsaved=true;reps.splice(i,1);render()};row.insertCell().append(b)
 })
 showMetrics(m)
 $('note').textContent=warning+' '+(!all.length?'No se detectaron subidas suficientes. Revisá la escala y el encuadre.':'')
 $('csv').disabled=!reps.length;$('restore').hidden=all.length===reps.length
 let c=$('chart'),w=c.width=c.clientWidth*2,h=c.height=320,g=c.getContext('2d')
 let heights=points.map(p=>100*scale*(points[0].y-p.y)),lo=Math.floor(Math.min(...heights)),hi=Math.max(lo+1,Math.ceil(Math.max(...heights)))
 let Y=z=>30+(hi-z)/(hi-lo)*245,X=i=>78+i*(w-100)/(points.length-1)
 g.font='24px Arial';g.fillStyle='#bbb';g.strokeStyle='#393c40'
 for(let y of [lo,(lo+hi)/2,hi]){g.fillText(Math.round(y),0,Y(y)+7);g.beginPath();g.moveTo(78,Y(y));g.lineTo(w,Y(y));g.stroke()}
 function line(a,b,color){g.strokeStyle=color;g.lineWidth=5;g.beginPath();for(let i=a;i<=b;i++)g.lineTo(X(i),Y(heights[i]));g.stroke()}
 line(0,points.length-1,'#8d9298');for(let r of reps)line(r.a,r.b,lime)
  /* El embed se entera cuando hay un resultado para revisar (lifecycle #1).
     Si ya no quedan reps (excluidas o recalibradas), se invalida el preview. */
  if(window.BARRA_ONRESULT&&reps.length)window.BARRA_ONRESULT({reps:reps.length})
  else if(window.BARRA_ONWORK)window.BARRA_ONWORK()
 }
$('restore').onclick=()=>{reps=all.slice();render()}
$('csv').onclick=()=>{
 unsaved=false
 let a=document.createElement('a');a.download='Barra-'+lift+'.csv'
 let data=exportData()
 a.href=URL.createObjectURL(new Blob(['\ufeff'+data.join('\r\n')],{type:'text/csv'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
/* Snapshot inmutable de la serie revisada para el embed (mismas fórmulas que
   el CSV, sin redondear). Lives en snapshot.js; acá se une con el estado vivo. */
window.BARRA_HAS_REPS=()=>reps.length>0
window.BARRA_SNAPSHOT=()=>window.BARRA_SNAPSHOT_MODULE.buildSnapshot(reps,configValues(),
  {lift:({'Sentadilla':'squat','Banca':'bench_press','Peso muerto':'deadlift'})[lift]||'squat',view:rearView?'rear_three_quarter':'side',rearView,diamCm:Number($('diam').value),example,warning})
/* pwa.js lo usa para no activar una actualización durante un análisis o con
   trabajo sin guardar (video cargado, calificación o series no guardadas). */
window.BARRA_BUSY=()=>busy
window.BARRA_UNSAVED_WORK=()=>unsaved||busy
window.BARRA_MARK_SAVED=()=>{unsaved=false}
window.BARRA_MARK_DIRTY=()=>{unsaved=true}

// node tools/generate-bench-demo.cjs [deadlift] (FFmpeg con librsvg y libx264).
// Recrea el ejemplo sin imágenes, entrenamientos ni tipografías externas.
const {execFileSync}=require('node:child_process')
const {mkdtempSync,writeFileSync,rmSync}=require('node:fs')
const {tmpdir}=require('node:os')
const {join}=require('node:path')

const deadlift=process.argv[2]==='deadlift'
const background=`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">
<defs>
 <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
  <path d="M0 40V0H40" stroke="#30383a" stroke-width="1.5" fill="none"/>
 </pattern>
 <linearGradient id="steel">
  <stop stop-color="#6c7578"/><stop offset=".18" stop-color="#444b4e"/>
  <stop offset=".8" stop-color="#393e40"/><stop offset="1" stop-color="#272d2f"/>
 </linearGradient>
 <linearGradient id="plate" x2="0" y2="1">
  <stop stop-color="#e2ff69"/><stop offset="1" stop-color="#b4df39"/>
 </linearGradient>
</defs>
<rect width="640" height="480" fill="#191e20"/>
<rect width="640" height="450" fill="url(#grid)"/>
<path d="M0 449H640V480H0" fill="#101314"/>
<ellipse cx="319" cy="464" rx="287" ry="8" fill="#080a0b"/>`
const platform=`<path d="M41 450H599L617 463H23Z" fill="#454c4e"/>
<path d="M23 463H617V472H23Z" fill="#262b2d"/>
<path d="M41 450H599" stroke="#717d76" stroke-width="2"/>
<path d="M147 452L142 462M493 452L498 462" stroke="#191e20" stroke-width="3"/>`
const bench=`
<!-- Rack de perfil y soporte de la barra -->
<rect x="165" y="37" width="26" height="420" fill="url(#steel)"/>
${Array.from({length:16},(_,i)=>`<circle cx="178" cy="${53+24*i}" r="5" fill="#111517"/>`).join('')}
<path d="M162 144H194V164H251V153H262V176H220L194 197H162Z" fill="#646e71"/>
<path d="M194 164H251M251 164V153" stroke="#a9b3b4" stroke-width="3" fill="none"/>
<circle cx="178" cy="173" r="6" fill="#292f31" stroke="#97a0a1"/>
<!-- Banco -->
<path d="M79 450H255V465H79ZM484 450H579V465H484Z" fill="#3e4447"/>
<path d="M207 334H552V353H207Z" fill="#32393c"/>
<path d="M194 444L278 348M456 348L522 420" stroke="#3e4447" stroke-width="13"/>
${[201,520].map(x=>`<rect x="${x}" y="349" width="24" height="101" fill="url(#steel)"/>
<circle cx="${x+12}" cy="362" r="4" fill="#222729" stroke="#687174"/>`).join('')}
<rect x="194" y="311" width="420" height="28" rx="7" stroke="#666f71" fill="#252b2e"/>
<path d="M201 315H607" stroke="#51595b" stroke-width="2"/>
<path d="M201 335H607" stroke="#151818" stroke-width="3"/>`

const scene=background+(deadlift?platform:bench)
function frame(x,y){
 return scene+`<g transform="translate(${Math.round(x)} ${Math.round(y)})">
 <circle r="89" fill="url(#plate)" stroke="#95b731" stroke-width="2"/>
 <circle r="80" stroke="#acce33" fill="none" stroke-width="4"/>
 <circle r="38" fill="#2a3032" stroke="#a4c732" stroke-width="4"/>
 <circle r="28" fill="#454c4e" stroke="#d9dede" stroke-width="3"/>
 <circle r="21" fill="#111315"/><circle r="10" fill="#d7dbdd"/>
 </g></svg>`
}

// Cada fila indica cuadros hasta el destino y centro final en píxeles.
// 4 px/cm. Disco de 45 cm, despegue de 10 cm y empujes de 30 cm.
// Peso muerto desde el piso. Dos tirones de 55 cm en 1,10 y 1,50 s.
const poses=deadlift?[
 [24,320,360],[33,312,140],[21,312,140],[18,320,360],[24,320,360],
 // Segundo tirón: desaceleración a media altura y recuperación antes del bloqueo.
 [16,316,260],[12,315,240],[17,312,140],[21,312,140],[18,320,360],[35,320,360]
]:[
 [15,240,158],[12,240,118],[15,320,118],
 [30,362,238],[30,362,238],[18,320,118],[15,320,118],
 [30,362,238],[12,362,238],[27,320,118],[21,320,118],
 [9,320,110],[12,240,110],[9,240,158],[14,240,158]
]
const dir=mkdtempSync(join(tmpdir(),'barra-bench-'))
try{
 let n=0,x=poses[0][1],y=poses[0][2]
 const write=(x,y)=>writeFileSync(join(dir,`frame-${n++}.svg`),frame(x,y))
 write(x,y)
 for(const [count,tx,ty] of poses){
  for(let i=1;i<=count;i++){
   // Conservar el despegue y el bloqueo al redondear cada cuadro a píxeles.
   const linear=deadlift ? .45 : .05
   const t=i/count,s=linear*t+(1-linear)*t*t*(3-2*t)
   // Al despegar del pecho la barra se acerca primero a los hombros.
   write(x+(tx-x)*(!deadlift&&ty<y?1-(1-s)**2:s),y+(ty-y)*s)
  }
  x=tx;y=ty
 }
 execFileSync('ffmpeg',['-y','-v','error','-framerate','30','-i',join(dir,'frame-%d.svg'),
  '-c:v','libx264','-crf','22','-preset','slow','-pix_fmt','yuv420p','-g','30','-movflags','+faststart',
  join(__dirname,'../barra-vbt/',deadlift?'deadlift-demo.mp4':'bench-demo.mp4')])
}finally{
 rmSync(dir,{recursive:true,force:true})
}

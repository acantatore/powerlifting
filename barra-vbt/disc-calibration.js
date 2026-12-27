// Suggestions live only while calibrating. The tracker still receives the same
// two or three marks as manual calibration, never a size in centimetres.
;(()=>{
 'use strict'
 const script=new URL(document.currentScript.src)
 const workerURL=new URL('disc-detector.js',script)
 workerURL.search=script.search
 const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n))

 window.createDiscCalibration=function(canvas,canEdit,apply){
  let worker,timer,drag,rear,choices=[],selected=null
  function cancel(){
   clearTimeout(timer)
   worker?.terminate()
   worker=null
  }
  function reset(){
   cancel()
   choices=[]
   selected=null
   drag=null
   canvas.classList.remove('adjustDisc')
   canvas.removeAttribute('tabindex')
  }
  function update(disc){
   selected=disc
   const marks=[]
   if(disc){
    const {x,y,r,rx}=disc
    marks.push([x,y-r],[x,y+r])
    if(rear)marks.push([x+rx,y])
   }
   apply(marks,choices.length)
  }
  function scan(frame,rearView){
   reset()
   rear=rearView
   timer=setTimeout(()=>{
    try{
     const image=frame()
     if(!image)return
     const task=worker=new Worker(workerURL)
     task.onmessage=({data})=>{
      if(task!==worker)return
      cancel()
      choices=data
      if(choices.length){
       canvas.classList.add('adjustDisc')
       canvas.tabIndex=0
      }
      update(choices.length===1?choices[0]:null)
     }
     const fallback=()=>{if(task===worker){cancel();update(null)}}
     task.onerror=task.onmessageerror=fallback
     timer=setTimeout(fallback,3000)
     task.postMessage({data:image.data,width:canvas.width,height:canvas.height,rear},[image.data.buffer])
    }catch{cancel();update(null)}
   },100)
  }
  function overlay(ctx,color){
   if(!choices.length)return
   const unit=canvas.width/(canvas.getBoundingClientRect().width||canvas.width)
   ctx.save()
   ctx.lineWidth=2*unit
   ctx.strokeStyle='white'
   ctx.setLineDash([5*unit,4*unit])
   for(const d of choices){
    if(d===selected)continue
    ctx.beginPath()
    ctx.ellipse(d.x,d.y,d.rx,d.r,0,0,2*Math.PI)
    ctx.stroke()
   }
   if(selected){
    const {x,y,rx,r}=selected
    ctx.setLineDash([])
    ctx.fillStyle=color
    ctx.strokeStyle='#101113'
    ctx.lineWidth=unit
    for(const [a,b] of [[x-rx,y],[x+rx,y],[x,y-r],[x,y+r]]){
     ctx.beginPath()
     ctx.arc(a,b,Math.min(5*unit,rx*.24),0,Math.PI*2)
     ctx.fill()
     ctx.stroke()
    }
   }
   ctx.restore()
  }
  function position(e){
   const b=canvas.getBoundingClientRect(),unit=canvas.width/b.width
   return {x:(e.clientX-b.left)*unit,y:(e.clientY-b.top)*canvas.height/b.height,unit}
  }
  function adjust(original,mode,dx,dy){
   const {x,y,r,rx}=original
   const maxX=Math.min(x,canvas.width-1-x),maxY=Math.min(y,canvas.height-1-y)
   if(mode==='move'){
    selected.x=clamp(x+dx,rx,canvas.width-1-rx)
    selected.y=clamp(y+dy,r,canvas.height-1-r)
   }else if(rear&&mode==='width'){
    selected.rx=clamp(rx+dx,Math.max(9,r*.3),Math.min(maxX,r*1.05))
   }else{
    const aspect=rx/r
    selected.r=clamp(r+dy,Math.max(16,9/aspect),Math.min(maxX/aspect,maxY))
    selected.rx=selected.r*aspect
   }
   update(selected)
  }
  canvas.addEventListener('pointerdown',e=>{
   if(!canEdit()||!choices.length||!e.isPrimary||e.button!==0)return
   const {x,y,unit}=position(e)
   const distance=d=>Math.hypot((x-d.x)/d.rx,(y-d.y)/d.r)
   const hit=choices.filter(d=>distance(d)<=1+Math.min(.45,14*unit/d.rx))
    .sort((a,b)=>distance(a)-distance(b))[0]
   if(!hit)return
   if(hit!==selected){update(hit);return}
   const a=(x-hit.x)/hit.rx,b=(y-hit.y)/hit.r
   const rim=distance(hit)>Math.max(.58,1-14*unit/hit.rx)
   const mode=!rim?'move':rear&&Math.abs(a)>Math.abs(b)?'width':'radius'
   drag={id:e.pointerId,x,y,mode,original:{...hit}}
   canvas.setPointerCapture(e.pointerId)
  })
  canvas.addEventListener('pointermove',e=>{
   if(!canEdit()||drag?.id!==e.pointerId)return
   const {x,y}=position(e),{original:d,mode}=drag
   const dx=x-drag.x,dy=y-drag.y
   if(mode==='move')adjust(d,mode,dx,dy)
   else if(mode==='width')adjust(d,mode,dx*Math.sign(drag.x-d.x),0)
   else{
    const distance=(a,b)=>Math.hypot((a-d.x)*d.r/d.rx,b-d.y)
    adjust(d,mode,0,distance(x,y)-distance(drag.x,drag.y))
   }
  })
  canvas.addEventListener('lostpointercapture',e=>{if(drag?.id===e.pointerId)drag=null})
  canvas.addEventListener('keydown',e=>{
   if(!canEdit()||!choices.length)return
   if(e.key==='Enter'){
    e.preventDefault()
    update(choices[(choices.indexOf(selected)+1)%choices.length])
    return
   }
   if(!selected||e.ctrlKey||e.metaKey||e.altKey)return
   const step=e.shiftKey?5:1
   const action={ArrowLeft:['move',-step,0],ArrowRight:['move',step,0],
    ArrowUp:['move',0,-step],ArrowDown:['move',0,step],
    '+':['radius',0,step],'-':['radius',0,-step],
    '[':['width',-step,0],']':['width',step,0]}[e.key]
   if(!action||(!rear&&action[0]==='width'))return
   e.preventDefault()
   adjust({...selected},...action)
  })
  return {scan,reset,cancel,overlay,get active(){return choices.length>0}}
 }
})()

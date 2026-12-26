// Classic worker script. The caller owns the initialized Blood instance.
;(()=>{
 'use strict'
 const reasons=[
  'Sin descenso previo · posible despegue',
  'Reversión durante el empuje',
  'Incompleta · sin bloqueo',
  'Bloqueo dudoso',
  'Reversión durante la subida'
 ]
 // The ABI uses counts of doubles for slices and bytes for allocation.
 const rowSize=9
 function run(e,P,capacity,invoke){
  const inputSize=P.length*3,outputSize=capacity*rowSize
  const bytes=(inputSize+outputSize)*8
  if(bytes>0xffffffff)throw new RangeError('Trajectory too large')
  const ptr=e.blood_alloc(bytes,16)>>>0
  if(!ptr)throw new RangeError('Detection allocation failed')
  try{
   const data=new Float64Array(e.memory.buffer,ptr,inputSize)
   for(let i=0;i<P.length;i++){
    data[3*i]=P[i].t
    data[3*i+1]=P[i].y
    data[3*i+2]=P[i].lost?1:0
   }
   const out=ptr+inputSize*8
   const n=invoke(ptr,inputSize,out,outputSize)
   if(n<0||n>capacity)throw new RangeError('Invalid detection bounds')
   // The call can grow memory, invalidating earlier views.
   const rows=new Float64Array(e.memory.buffer,out,n*rowSize)
   const reps=[]
   for(let i=0;i<rows.length;i+=rowSize){
    const [a,b,mean,peak,dist,duration,t,flags,loss]=rows.subarray(i,i+rowSize)
    const r={a,b,mean,peak,dist,duration,t}
    const why=reasons.filter((_,bit)=>flags&(1<<bit))
    if(loss){
     const p=P[loss-1]
     why.push('Pérdida de seguimiento · '+(p.lossTime??p.t).toFixed(2)+' s')
    }
    if(why.length)r.reason=why.join(' · ')
    reps.push(r)
   }
   return reps
  }finally{e.blood_free(ptr,bytes)}
 }
 function detect(e,P,s,min,rear=false,bench=min===.08&&!rear,deadlift=false){
  if(P.length<2)return []
  const mode=deadlift?3:bench?2:rear?1:0
  return run(e,P,P.length,(...buffers)=>e.barra_detect(...buffers,s,min,mode))
 }
 function measure(e,P,s,a,b){
  return run(e,P,1,(...buffers)=>e.barra_measure(...buffers,s,a,b))[0]
 }
 globalThis.BARRA_DETECTION={detect,measure}
})()

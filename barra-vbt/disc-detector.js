// One calibration frame, off the UI thread. Coordinates are in tracker pixels,
// not CSS pixels. Never infer a physical diameter from the image.
'use strict'
function findDiscs(frame){
 const plates=search(frame,false)
 // Only retry a miss. Expand shadow detail on the same frame without
 // lowering the rim threshold, moving the playhead or modifying tracker pixels.
 return plates.length?plates:search(frame,true)
}
function search({data,width:w,height:h,rear=false},liftShadows){
 const size=w*h, maxR=Math.floor((rear?h:Math.min(w,h))/2)
 if(maxR<16)return []
 const gray=new Float32Array(size),gx=new Float32Array(size),gy=new Float32Array(size)
 const strength=new Float32Array(size),edges=[]
 for(let i=0,j=0;i<size;i++,j+=4)gray[i]=(data[j]*3+data[j+1]*6+data[j+2])/10
 if(liftShadows)for(let i=0;i<size;i++)gray[i]=Math.sqrt(255*gray[i])
 // Smooth compression artifacts and spread narrow edges over adjacent pixels.
 const tmp=gray.slice()
 for(let y=0;y<h;y++)for(let i=y*w+2;i<(y+1)*w-2;i++){
  tmp[i]=(gray[i-2]+4*gray[i-1]+6*gray[i]+4*gray[i+1]+gray[i+2])/16
 }
 for(let i=2*w;i<size-2*w;i++)gray[i]=(tmp[i-2*w]+4*tmp[i-w]+6*tmp[i]+4*tmp[i+w]+tmp[i+2*w])/16
 // Sobel normals. Ignore weak edges and cap the number of votes in busy scenes.
 for(let y=1;y<h-1;y++)for(let i=y*w+1;i<(y+1)*w-1;i++){
  const a=gray[i+w+1]-gray[i-w-1],b=gray[i-w+1]-gray[i+w-1]
  const x=(a+b+2*(gray[i+1]-gray[i-1]))/4
  const v=(a-b+2*(gray[i+w]-gray[i-w]))/4
  const mag=Math.sqrt(x*x+v*v)
  if(mag<6)continue
  strength[i]=Math.min(1,mag/120);gx[i]=x/mag;gy[i]=v/mag
  if(mag>=9)edges.push(i)
 }
 if(edges.length<60)return []
 const bins=Math.ceil(w/3),rows=Math.ceil(h/3)
 const votes=new Uint32Array(bins*rows),peaks=[]
 const samples=96,cos=new Float64Array(samples),sin=new Float64Array(samples)
 for(let i=0;i<samples;i++){
  cos[i]=Math.cos(i*Math.PI*2/samples)
  sin[i]=Math.sin(i*Math.PI*2/samples)
 }
 // A rim needs radial edges with consistent polarity around most of the
 // circumference. A straight rack post or a partial arc is not enough.
 function score(x,y,r,aspect){
  const rx=r*aspect
  if(rx<9||x-rx<1||x+rx>w-2||y-r<1||y+r>h-2)return 0
  let pos=0,neg=0
  for(let k=0;k<samples;k++){
   const c=cos[k],s=sin[k]
   const i=Math.round(y+r*s)*w+Math.round(x+rx*c)
   const dot=gx[i]*c+gy[i]*s*aspect
   if(dot*dot>.78*(c*c+s*s*aspect*aspect)){
    const weight=.8+.2*strength[i]
    if(dot>0)pos+=weight
    else neg+=weight
   }
  }
  return (Math.max(pos,neg)+.35*Math.min(pos,neg))/samples
 }
 // Count votes for similar radii together so equipment elsewhere in the
 // frame cannot overwhelm a dim rim by voting across unrelated radii.
 const bandWidth=24
 const bands=Array.from({length:Math.floor(maxR/bandWidth)+1},()=>new Uint16Array(votes.length))
 for(const aspect of rear?[1,.9,.8,.7,.6,.5,.4]:[1]){
  for(const band of bands)band.fill(0)
  votes.fill(0)
  const stride=Math.max(1,edges.length/13000)
  for(let j=0;j<edges.length;j+=stride){
   const i=edges[Math.floor(j)],x=i%w,y=Math.floor(i/w)
   // For an axis-aligned ellipse the normal points along (dx/aspect²,dy).
   const u=gx[i]*aspect,v=gy[i],length=Math.sqrt(u*u+v*v)
   const dx=u*aspect/length,dy=v/length
   for(const sign of [-1,1]){
    for(let r=16;r<=maxR;r+=2){
     const a=x+sign*r*dx,b=y+sign*r*dy
     if(a<r*aspect||b<r||a>=w-r*aspect||b>=h-r)break
     bands[Math.floor(r/bandWidth)][Math.floor(b/3)*bins+Math.floor(a/3)]++
    }
   }
  }
  for(const band of bands)for(let i=0;i<votes.length;i++)votes[i]=Math.max(votes[i],band[i])
  const centers=[]
  for(let i=bins+1;i<votes.length-bins-1;i++){
   if(!votes[i]||votes[i]<votes[i-1]||votes[i]<votes[i+1]||votes[i]<votes[i-bins]||votes[i]<votes[i+bins])continue
   let n=0,background=0
   for(let k=i-bins;k<=i+bins;k+=bins)n+=votes[k-1]+votes[k]+votes[k+1]
   // Favor isolated peaks over busy patches. Compare a 3x3 block
   // against the 24 bins around a 7x7 square.
   if(i%bins<3||i%bins>=bins-3||i<3*bins||i>=votes.length-3*bins)continue
   for(let k=i-3*bins;k<=i+3*bins;k+=bins)background+=votes[k-3]+votes[k+3]
   for(let k=i-2;k<=i+2;k++)background+=votes[k-3*bins]+votes[k+3*bins]
   if(n>=15)centers.push({x:i%bins*3+1,y:Math.floor(i/bins)*3+1,n:n-background*.28})
  }
  centers.sort((a,b)=>b.n-a.n)
  const tested=[]
  for(const {x,y} of centers){
   if(tested.some(p=>Math.hypot(x-p.x,y-p.y)<12))continue
   tested.push({x,y})
   const limit=Math.min(y,h-1-y,x/aspect,(w-1-x)/aspect)
   let best=0,radius=0
   for(let r=16;r<=limit;r++){
    const quality=score(x,y,r,aspect)
    if(quality<.28)continue
    // Prefer the outer rim over a concentric hub.
    const rank=quality*Math.sqrt(r)
    if(rank>best){best=rank;radius=r}
   }
   if(radius)peaks.push({x,y,r:radius,aspect,rank:best})
   if(tested.length>=16)break
  }
 }
 const result=[]
 for(const p of peaks.sort((a,b)=>b.rank-a.rank)){
  if(result.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<Math.max(q.r,p.r)*.6))continue
  // Refine the coarse search on a sparse grid before sampling each
  // pixel. Keep a stricter threshold on small or narrow contours.
  let best=null
  function refine(cx,cy,cr,aspect,range,step){
   for(let x=cx-range;x<=cx+range;x+=step)for(let y=cy-range;y<=cy+range;y+=step){
    for(let r=cr-range;r<=cr+range;r+=step){
     if(r<16)continue
     const quality=score(x,y,r,aspect)
     if(!best||quality*r>best.quality*best.r)best={x,y,r,rx:Math.round(r*aspect),quality}
    }
   }
  }
  refine(p.x,p.y,p.r,p.aspect,8,2)
  if(!best||best.quality<.32)continue
  const {x,y,r}=best
  for(const a of rear?[p.aspect,p.aspect-.05,Math.min(1,p.aspect+.05)]:[1]){
   refine(x,y,r,a,2,1)
  }
  const threshold=Math.min(best.r,best.rx)<44 ? .64 : .53
  if(best.quality>=threshold)result.push(best)
  if(result.length===5)break
 }
 return result.sort((a,b)=>b.r*b.quality-a.r*a.quality)
}
if(typeof module!=='undefined')module.exports=findDiscs
else self.onmessage=({data})=>self.postMessage(findDiscs(data))

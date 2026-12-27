// One calibration frame, off the UI thread. Coordinates are in tracker pixels,
// not CSS pixels. Never infer a physical diameter from the image.
'use strict'
function findDiscs({data,width:w,height:h,rear=false}){
 const size=w*h, maxR=Math.floor((rear?h:Math.min(w,h))/2)
 if(maxR<16)return []
 const gray=new Float32Array(size),gx=new Float32Array(size),gy=new Float32Array(size)
 const strength=new Float32Array(size),edges=[]
 for(let i=0,j=0;i<size;i++,j+=4)gray[i]=(data[j]*3+data[j+1]*6+data[j+2])/10
 // Sobel normals. Ignore weak edges and cap the number of votes in busy scenes.
 for(let y=1;y<h-1;y++)for(let i=y*w+1;i<(y+1)*w-1;i++){
  const a=gray[i+w+1]-gray[i-w-1],b=gray[i-w+1]-gray[i+w-1]
  const x=(a+b+2*(gray[i+1]-gray[i-1]))/4
  const v=(a-b+2*(gray[i+w]-gray[i-w]))/4
  const mag=Math.sqrt(x*x+v*v)
  if(mag<18)continue
  strength[i]=Math.min(1,mag/120);gx[i]=x/mag;gy[i]=v/mag;edges.push(i)
 }
 if(edges.length<60)return []
 const bins=Math.ceil(w/3),rows=Math.ceil(h/3)
 const votes=new Uint32Array(bins*rows),peaks=[]
 const angles=Array.from({length:96},(_,i)=>[Math.cos(i*Math.PI/48),Math.sin(i*Math.PI/48)])
 // A rim needs radial edges with consistent polarity around most of the
 // circumference. A straight rack post or a partial arc is not enough.
 function score(x,y,r,aspect){
  const rx=r*aspect
  if(rx<9||x-rx<1||x+rx>w-2||y-r<1||y+r>h-2)return 0
  let pos=0,neg=0
  for(const [c,s] of angles){
   const i=Math.round(y+r*s)*w+Math.round(x+rx*c)
   const dot=gx[i]*c+gy[i]*s*aspect
   if(dot*dot>.78*(c*c+s*s*aspect*aspect)){
    const weight=.8+.2*strength[i]
    if(dot>0)pos+=weight
    else neg+=weight
   }
  }
  return (Math.max(pos,neg)+.35*Math.min(pos,neg))/angles.length
 }
 for(const aspect of rear?[1,.9,.8,.7,.6,.5,.4]:[1]){
  votes.fill(0)
  const stride=Math.max(1,edges.length/9000)
  for(let j=0;j<edges.length;j+=stride){
   const i=edges[Math.floor(j)],x=i%w,y=Math.floor(i/w)
   // For an axis-aligned ellipse the normal points along (dx/aspect²,dy).
   const u=gx[i]*aspect,v=gy[i],length=Math.sqrt(u*u+v*v)
   const dx=u*aspect/length,dy=v/length
   for(const sign of [-1,1]){
    for(let r=16;r<=maxR;r+=2){
     const a=x+sign*r*dx,b=y+sign*r*dy
     if(a<r*aspect||b<r||a>=w-r*aspect||b>=h-r)break
     votes[Math.floor(b/3)*bins+Math.floor(a/3)]++
    }
   }
  }
  const centers=[]
  for(let i=bins+1;i<votes.length-bins-1;i++){
   if(!votes[i]||votes[i]<votes[i-1]||votes[i]<votes[i+1]||votes[i]<votes[i-bins]||votes[i]<votes[i+bins])continue
   let n=0
   for(let k=i-bins;k<=i+bins;k+=bins)n+=votes[k-1]+votes[k]+votes[k+1]
   if(n>=15)centers.push({x:i%bins*3+1,y:Math.floor(i/bins)*3+1,n})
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
    if(quality<.33)continue
    // Prefer the outer rim over a concentric hub.
    const rank=quality*Math.sqrt(r)
    if(rank>best){best=rank;radius=r}
   }
   if(radius)peaks.push({x,y,r:radius,aspect,rank:best})
   if(tested.length>=12)break
  }
 }
 const result=[]
 for(const p of peaks.sort((a,b)=>b.rank-a.rank)){
  if(result.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<Math.max(q.r,p.r)*.6))continue
  let best=null
  for(let x=p.x-4;x<=p.x+4;x++)for(let y=p.y-4;y<=p.y+4;y++){
   for(let r=Math.max(16,p.r-6);r<=p.r+6;r++){
    for(const a of rear?[p.aspect,p.aspect-.05,Math.min(1,p.aspect+.05)]:[1]){
     const quality=score(x,y,r,a)
     if(quality>=.64&&(!best||quality*r>best.quality*best.r))best={x,y,r,rx:Math.round(r*a),quality}
    }
   }
  }
  if(best)result.push(best)
  if(result.length===5)break
 }
 return result.sort((a,b)=>b.r*b.quality-a.r*a.quality)
}
if(typeof module!=='undefined')module.exports=findDiscs
else self.onmessage=({data})=>self.postMessage(findDiscs(data))

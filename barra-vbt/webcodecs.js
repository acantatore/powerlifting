// Load vendor/mp4box.min.js first. The callback borrows a VideoFrame until it settles.
;(()=>{
 'use strict'
 const MiB=1024*1024
 function check(ok,reason){if(!ok)throw new Error(`WebCodecs: ${reason}`)}

 // Read box headers, not mdat. This also works for a multi-GB file with moov at EOF.
 function box(view,at,limit){
  let size=view.getUint32(at),header=8
  const type=String.fromCharCode(...new Uint8Array(view.buffer,at+4,4))
  if(size===1){size=Number(view.getBigUint64(at+8));header=16}
  else if(!size)size=limit-at
  check(size>=header&&size<=limit-at,'invalid box length')
  return {type,size,header}
 }
 async function metadata(blob,stop){
  let offset=0
  for(let i=0;i<4096&&offset+8<=blob.size;i++){
   if(stop())return
   const view=new DataView(await blob.slice(offset,offset+16).arrayBuffer())
   const {type,size,header}=box(view,0,blob.size-offset)
   if(type==='moov'){
    check(size<=16*MiB,'movie index too large')
    const bytes=await blob.slice(offset,offset+size).arrayBuffer()
    const data=new DataView(bytes)
    // QuickTime udta may contain non-ISO tags (e.g. ©swr). Hide these in the
    // private copy. Bound stsz before MP4Box expands constant-size samples.
    let remaining=1_000_000
    function inspect(at,end,depth){
     const children=['trak','mdia','minf','stbl']
     while(at<end){
      const b=box(data,at,end),next=at+b.size
      if(b.type==='udta'||b.type==='meta')data.setUint32(at+4,0x66726565) // free
      else if(b.type===children[depth])inspect(at+b.header,next,depth+1)
      else if(depth===4&&b.type==='stsz'){
       remaining-=data.getUint32(at+b.header+8)
       check(remaining>=0,'too many samples')
      }else if(b.type==='stz2')throw Error('WebCodecs: compact sample sizes unsupported')
      at=next
     }
    }
    inspect(header,size,0)
    const file=MP4Box.createFile(false)
    bytes.fileStart=0
    check(file.checkBuffer(bytes),'invalid index')
    file.parse()
    check(file.moov&&!file.moov.mvex,'missing or fragmented movie index')
    return {file,bytes}
   }
   offset+=size
  }
  throw Error('WebCodecs: no MP4/MOV index')
 }
 function rotation(matrix){
  const [a,b,u,c,d,v,,,w]=matrix
  const angle=['65536,0,0,65536','0,65536,-65536,0','-65536,0,0,-65536','0,-65536,65536,0'].indexOf([a,b,c,d].join(','))*90
  check(angle>=0&&!u&&!v&&w===1073741824,'unsupported display transform')
  return angle
 }
 function index({file,bytes},start,end){
  const {traks,mvhd}=file.moov
  const videos=traks.filter(t=>t.mdia?.hdlr?.handler==='vide')
  check(videos.length===1,'expected one video track')
  const [track]=videos,scale=track.mdia.mdhd.timescale
  const stbl=track.mdia.minf.stbl
  check(stbl.stsz?.sample_count>0&&stbl.stsz.sample_count<=300_000,'empty or oversized video track')
  check(stbl.stsd.entries.length===1,'multiple sample descriptions')
  const [entry]=stbl.stsd.entries,avc=entry.avcC
  check(avc&&['avc1','avc3'].includes(entry.type),'expected H.264')
  const config={codec:entry.getCodec(),codedWidth:entry.width,codedHeight:entry.height,
   description:bytes.slice(avc.start+avc.hdr_size,avc.start+avc.size),
   rotation:(rotation(mvhd.matrix)+rotation(track.tkhd.matrix))%360}
  check(scale>0&&mvhd.timescale>0,'invalid timescale')
  let delay=0,origin=0,until=Infinity
  if(track.edts){
   const edits=track.edts.elst?.entries?.slice()
   check(edits?.length,'invalid edit list')
   if(edits[0].media_time===-1)delay=edits.shift().segment_duration/mvhd.timescale
   const edit=edits[0]
   check(edits.length===1&&edit.media_rate_integer===1&&!edit.media_rate_fraction&&edit.media_time>=0,'unsupported edits')
   origin=edit.media_time
   until=delay+edit.segment_duration/mvhd.timescale
  }
  // Only expand the video index. MP4Box never receives any media payload.
  file.buildTrakSampleLists(track)
  const {samples}=track
  let first=samples.length,last=-1,anchor=-Infinity,anchorIndex=-1
  let beforeOrigin=false,atOrigin=false
  let finalPTS=-Infinity,nextPTS=Infinity,tail=0
  for(const s of samples){
   const t=delay+(s.cts-origin)/scale
   check(Number.isFinite(t),'invalid timestamp')
   if(s.cts<origin)beforeOrigin=true
   if(s.cts===origin)atOrigin=true
   s.time=t
   if(t<delay||t>=until)continue
   if(t>end+1e-9){nextPTS=Math.min(nextPTS,t);continue}
   if(t>finalPTS){finalPTS=t;tail=t+s.duration/scale}
   if(t<=start+1e-9){
    if(t>anchor){anchor=t;anchorIndex=s.number}
   }else first=Math.min(first,s.number)
   last=s.number
  }
  // For a cut through a frame, browsers can round the edit to a different
  // frame boundary. Let the same HTML video used for calibration handle it.
  check(!track.edts||!beforeOrigin||atOrigin,'edit between frame boundaries')
  if(anchorIndex>=0)first=Math.min(first,anchorIndex)
  check(last>=first,'no samples in range')
  while(first>0&&!samples[first].is_sync)first--
  check(samples[first].is_sync,'missing key frame')
  // Presentation order can differ from decode order. Don't decode beyond the cut.
  const boundary=Math.min(until,Number.isFinite(nextPTS)?nextPTS:tail)
  return {config,samples,first,last,from:Math.max(delay,anchor),until,finalPTS,boundary}
 }

 async function decode(blob,start,end,callback,shouldStop=()=>false){
  if(shouldStop())return
  check(globalThis.MP4Box&&globalThis.VideoDecoder&&globalThis.EncodedVideoChunk,'decoder unavailable')
  check(Number.isFinite(start)&&start>=0&&end>=start,'invalid range')
  const movie=await metadata(blob,shouldStop)
  if(!movie||shouldStop())return
  const {config,samples,first,last,from,until,finalPTS,boundary}=index(movie,start,end)
  const support=await VideoDecoder.isConfigSupported(config)
  check(support.supported&&(!config.rotation||support.config.rotation===config.rotation),'unsupported codec or rotation')
  if(shouldStop())return

  // Credit is returned only after consuming an output, not on dequeue (which
  // only indicates that the browser accepted an encoded chunk). Keep exact
  // movie times keyed by microseconds; B-frames are submitted in decode order.
  const pending=new Map(),ready=[]
  let wake,failed,finished=false,closed=false
  function fail(error){failed=error;wake?.()}
  const decoder=new VideoDecoder({
   output(frame){if(closed)frame.close();else{ready.push(frame);wake?.()}},error:fail
  })
  let cursor=first,previous=-Infinity,flushing=false
  let chunk,base=0,idleSince=0
  try{
   decoder.configure(config)
   while(!shouldStop()){
    if(failed)throw failed
    if(ready.length){
     const frame=ready.shift()
     try{
      const t=pending.get(frame.timestamp)
      check(pending.delete(frame.timestamp)&&t>=previous,'unexpected presentation order')
      check((frame.rotation??0)===config.rotation,'rotation not applied')
      if(t>=from&&t<until&&t<=end+1e-9){
       await callback(frame,t,t===finalPTS?boundary:undefined)
       previous=t
      }
     }finally{frame.close()}
     idleSince=0
    }else if(finished){
     check(!pending.size&&previous!==-Infinity,'incomplete decode')
     return
    }else if(cursor>last&&!flushing){
     flushing=true
     decoder.flush().then(()=>{finished=true;wake?.()},fail)
    }else if(cursor<=last&&pending.size<20){
     const {offset,size,time,is_sync}=samples[cursor++]
     check(Number.isSafeInteger(offset)&&offset>=0&&size>0&&size<=16*MiB&&offset+size<=blob.size,'invalid sample range')
     if(!chunk||offset<base||offset+size>base+chunk.byteLength){
      base=offset
      chunk=await blob.slice(base,base+Math.max(size,MiB)).arrayBuffer()
      if(shouldStop())return
      if(failed)throw failed
     }
     const timestamp=Math.round(time*1e6)
     check(!pending.has(timestamp),'duplicate timestamp')
     pending.set(timestamp,time)
     decoder.decode(new EncodedVideoChunk({timestamp,type:is_sync?'key':'delta',data:new Uint8Array(chunk,offset-base,size)}))
    }else{
     // Wake promptly even if cancellation happens while hardware is stalled.
     idleSince||=performance.now()
     check(performance.now()-idleSince<6000,'decoder stalled')
     await new Promise(resolve=>{
      const timer=setTimeout(()=>wake(),100)
      wake=()=>{clearTimeout(timer);wake=null;resolve()}
     })
    }
   }
  }finally{
   closed=true
   if(decoder.state!=='closed')decoder.close()
   for(const frame of ready)frame.close()
  }
 }
 globalThis.BARRA_VIDEO={decode}
})()

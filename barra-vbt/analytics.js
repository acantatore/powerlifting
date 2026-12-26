;(() => {
  function bind(e) {
    function run(fn, data, count) {
      const bytes = 8 * (data.length + count)
      const addr = e.blood_alloc(bytes,16) >>> 0
      if (!addr) throw Error('Blood allocation failed')
      try {
        new Float64Array(e.memory.buffer,addr,data.length).set(data)
        const out = addr + data.byteLength
        if (!fn(addr,data.length,out,count)) return null
        return new Float64Array(e.memory.buffer,out,count).slice()
      } finally { e.blood_free(addr,bytes) }
    }
    function metrics(rs,c) {
      const n = rs.length, a = new Float64Array(4+2*n)
      a.set([c.kg||0,c.rm||0,c.goal||0,c.limit||0])
      rs.forEach((r,i)=>{ a[4+i*2]=r.mean; a[5+i*2]=r.peak })
      const result = run(e.series,a,8+3*n)
      if (!result) return null
      const [best,mean,peak,hit,threshold,volume,intensity,watts] = result
      const loss = [], delta = [], power = []
      for(let i=0;i<n;i++) {
        loss.push(result[8+3*i]); delta.push(result[9+3*i]); power.push(result[10+3*i])
      }
      const m = {...c,best,peak,mean,loss,hit,first:threshold||null,n,
        volume:c.kg?volume:null,intensity:c.kg&&c.rm?intensity:null}
      // Internal display values must not change exported/history schemas.
      Object.defineProperty(m,'computed',{value:{delta,power,watts,volume,intensity}})
      return m
    }
    function profile(points,scale,{a,b}) {
      const data = new Float64Array(1+2*(b-a+1))
      data[0] = scale
      for(let i=a;i<=b;i++) {
        const p=points[i]
        if(!p || p.lost || !Number.isFinite(p.y) || !Number.isFinite(p.t) ||
          Math.abs(p.t-points[a].t-(i-a)/30)>.001) return null
        data[1+2*(i-a)] = p.x??0
        data[2+2*(i-a)] = p.y
      }
      const values = run(e.profile,data,7)
      if(!values) return null
      const [frame,speed,cm,fraction,maxDriftM,accelMs2,decelMs2]=values
      return {maxDriftM,accelMs2,decelMs2,marker:frame?{point:points[a+frame],speed,cm,fraction}:null}
    }
    function model(pairs,v) {
      const n=pairs.length
      if(n<3)return {n}
      const result=run(e.regression,new Float64Array([v||0,...pairs.flat()]),6)
      if(!result)return null
      const [slope,intercept,r2,max,min,value]=result
      return slope<0?{n,slope,intercept,r2,max,min,estimate:value||null}:{n,invalid:true}
    }
    return {metrics,profile,model}
  }
  globalThis.BARRA_ANALYTICS={bind}
})()
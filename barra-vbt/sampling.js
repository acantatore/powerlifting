// Project presentation intervals onto BARRA's review/history clock. Never
// change the time base on resume, even if the decoder fails mid-clip.
(() => {
  async function sample({blob,start,index,end,decode,stop,take}) {
    const time = () => start + index / 30
    let held, used = false, analysisError
    async function consume(frame) {
      try { await take(frame,time()) }
      catch (err) { analysisError = err; throw err }
      index++
    }
    if (blob && decode && !stop() && time() <= end) {
      try {
        const done = () => stop() || time() > end
        // VideoFrame timestamps have microsecond resolution. Hold only the
        // previous frame while waiting for its exclusive right boundary.
        let boundary
        await decode(blob,time(),end,async (frame,pts,exclusiveEnd) => {
          boundary=exclusiveEnd
          if (done()) return
          while (time() < pts - 1e-6 && !done()) {
            if (!held) throw Error('incomplete preroll')
            await consume(held)
            used = true
          }
          held?.close(); held = null
          if (!done()) {
            held = frame.clone()
            if (Math.abs(time()-pts) <= 1e-6) {
              await consume(held)
              used = true
            }
          }
        },done)
        if (held) {
          const until = boundary ?? (held.timestamp + held.duration) / 1e6
          while (!done() && time() < until - 1e-6) {
            await consume(held)
            used = true
          }
        }
      } catch (err) {
        // Tracking loss is handled by the UI, never replayed as a decode error.
        if (analysisError) throw analysisError
      } finally { held?.close() }
    }
    const fallback = !stop() && time() <= end
    while (!stop() && time() <= end) await consume(null)
    return used ? (fallback ? 'mixed' : 'webcodecs') : 'video'
  }
  globalThis.BARRA_SAMPLING = {sample}
})()

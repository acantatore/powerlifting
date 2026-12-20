// Servidor efímero sólo para test-mobile.py. No lee credenciales ni sale a Internet.
import { createServer } from 'node:https'
import { readFileSync } from 'node:fs'
import { createHevyServer } from '../../hevy-server/api.js'

const [key, cert] = process.argv.slice(2)
const contentTypes = {
  html:'text/html', js:'text/javascript', css:'text/css', webmanifest:'application/manifest+json',
  png:'image/png', mp4:'video/mp4'
}
async function provider(url, init) {
  if (String(url) === 'https://hevy.com/api/token' && init.method === 'POST') {
    return Response.json({
      access_token:'fake-access', token_type:'Bearer', expires_in:3600,
      refresh_token:'fake-refresh', username:'discard-profile'
    })
  }
  const endpoint = new URL(url)
  if (endpoint.origin !== 'https://api.hevyapp.com' || endpoint.pathname !== '/v1/workouts' ||
      init.method !== 'GET' || init.headers.Authorization !== 'Bearer fake-access') {
    throw new Error('Solicitud inesperada')
  }
  const page = Number(endpoint.searchParams.get('page'))
  if (page === 3) return new Response(null, {status:401})
  return Response.json({
    page, page_count:3, workouts:[{
      id:'private-workout', start_time:'2026-04-12T15:00:00Z', notes:'discard-notes',
      exercises:[{
        title: page === 1 ? 'Squat (Barbell)' : 'Bench Press (Barbell)',
        exercise_template_id: page === 1 ? 'SQUAT' : '79D0BB3A',
        sets:[0,1].map(index => ({index, weight_kg:137.5, reps:index+2}))
      }]
    }]
  })
}

let api
const server = createServer({key:readFileSync(key),cert:readFileSync(cert)}, (req,res) => {
  const url = new URL(req.url, 'https://127.0.0.1')
  if (url.pathname.startsWith('/api/')) return api.emit('request', req, res)
  const path = url.pathname === '/' ? '/index.html' : url.pathname
  const type = contentTypes[path.split('.').at(-1)]
  if (req.method === 'GET' && type && /^\/(icons\/)?[\w.-]+$/.test(path)) {
    try {
      const data = readFileSync(new URL('../../barra-vbt'+path, import.meta.url))
      res.writeHead(200, {'Content-Type':type, 'Content-Length':data.length})
      return res.end(data)
    } catch {}
  }
  res.writeHead(404).end()
})
server.listen(0, '127.0.0.1', () => {
  const origin = 'https://127.0.0.1:' + server.address().port
  api = createHevyServer({origin, clientId:'fixture', clientSecret:'fake-private', fetchImpl:provider})
  console.log(origin)
})

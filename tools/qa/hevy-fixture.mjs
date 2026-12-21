// Servidor efímero sólo para test-mobile.py. No lee credenciales ni sale a Internet.
import { createServer } from 'node:https'
import { readFileSync } from 'node:fs'
import { createBarraServer } from '../../hevy-server/site.js'

const [key, cert] = process.argv.slice(2)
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

let app
const server = createServer({key:readFileSync(key),cert:readFileSync(cert)}, (req,res) => {
  app.emit('request',req,res)
})
server.on('close', () => app.emit('close'))
server.listen(0, '127.0.0.1', () => {
  const origin = 'https://127.0.0.1:' + server.address().port
  app = createBarraServer({origin, clientId:'fixture', clientSecret:'fake-private',
    owner:'BARRA QA', contact:'test@example.org', fetchImpl:provider})
  console.log(origin)
})

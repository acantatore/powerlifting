import { createBarraServer } from './site.js';

const server = createBarraServer({
  origin: process.env.BARRA_ORIGIN,
  clientId: process.env.HEVY_CLIENT_ID,
  clientSecret: process.env.HEVY_CLIENT_SECRET,
  owner: process.env.PRIVACY_OWNER,
  contact: process.env.PRIVACY_EMAIL
});
const port = Number(process.env.PORT || 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT inválido');
server.listen(port, process.env.BARRA_HOST || '127.0.0.1');
process.once('SIGTERM', () => server.close());

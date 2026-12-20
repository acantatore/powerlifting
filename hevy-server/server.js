import { createHevyServer } from './api.js';

const server = createHevyServer({
  origin: process.env.BARRA_ORIGIN,
  clientId: process.env.HEVY_CLIENT_ID,
  clientSecret: process.env.HEVY_CLIENT_SECRET
});
const port = Number(process.env.PORT || 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT inválido');
server.listen(port, '127.0.0.1');

// OAuth confidencial. Las únicas URLs externas son las documentadas por Hevy.
import * as oauth from 'oauth4webapi';

const provider = {
  issuer: 'https://hevy.com',
  authorization_endpoint: 'https://hevy.com/oauth/authorize',
  token_endpoint: 'https://hevy.com/api/token'
};
const scope = 'read-workout';
const pageSize = 5;

function checkScope(granted) {
  // Hevy elige los permisos en el registro y no siempre devuelve "scope".
  if (granted !== undefined && granted !== scope) throw new Error('Permisos inesperados');
}

function credentials(result, now) {
  checkScope(result.scope);
  if (result.token_type !== 'bearer' || !result.refresh_token ||
      !Number.isFinite(result.expires_in) || result.expires_in <= 0) {
    throw new Error('Respuesta OAuth incompleta');
  }
  // Descartar user_id, username, profile_pic y todo otro dato del perfil.
  return {
    access: result.access_token,
    refresh: result.refresh_token,
    expires: now() + result.expires_in * 1000
  };
}

function string(value) {
  if (typeof value !== 'string') throw new Error('Campo de texto inválido');
  return value;
}

function workoutPage(data, page) {
  if (data.page !== page || !Number.isSafeInteger(data.page_count) || data.page_count < 0 ||
      !Array.isArray(data.workouts) || data.workouts.length > pageSize) {
    throw new Error('Página inválida');
  }
  // Solo estos campos cruzan al navegador, incluso si Hevy amplía su API.
  const workouts = data.workouts.map(({ start_time, exercises }) => ({
    start_time: string(start_time),
    exercises: exercises.map(({ title, exercise_template_id, sets }) => ({
      title: string(title),
      exercise_template_id: string(exercise_template_id),
      sets: sets.map(({ index, weight_kg, reps, type }) => {
        if (!Number.isSafeInteger(index) || index < 0 ||
            (weight_kg !== null && !Number.isFinite(weight_kg)) ||
            (reps !== null && !Number.isSafeInteger(reps))) throw new Error('Serie inválida');
        const set = { index, weight_kg, reps };
        if (['warmup','dropset','failure'].includes(type)) set.type = type;
        return set;
      })
    }))
  }));
  return { page, page_count: data.page_count, workouts };
}

export function hevyClient({ origin, clientId, clientSecret, fetchImpl = fetch, now }) {
  const client = { client_id: clientId };
  const auth = oauth.ClientSecretPost(clientSecret);
  const callback = origin + '/api/hevy/callback';
  const options = signal => ({
    [oauth.customFetch]: fetchImpl,
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)])
  });

  return {
    async authorize() {
      const state = oauth.generateRandomState();
      const verifier = oauth.generateRandomCodeVerifier();
      const url = new URL(provider.authorization_endpoint);
      url.search = new URLSearchParams({
        response_type: 'code', client_id: clientId, redirect_uri: callback, state, scope,
        code_challenge_method: 'S256',
        code_challenge: await oauth.calculatePKCECodeChallenge(verifier)
      });
      return { url: url.href, state, verifier };
    },

    async exchange(params, { state, verifier }, signal) {
      const validated = oauth.validateAuthResponse(provider, client, params, state);
      if (validated.has('scope')) checkScope(validated.getAll('scope').join(' '));
      const response = await oauth.authorizationCodeGrantRequest(
        provider, client, auth, validated, callback, verifier, options(signal)
      );
      return credentials(await oauth.processAuthorizationCodeResponse(provider, client, response), now);
    },

    async refresh(token, signal) {
      const response = await oauth.refreshTokenGrantRequest(provider, client, auth, token, options(signal));
      const next = credentials(await oauth.processRefreshTokenResponse(provider, client, response), now);
      if (next.refresh === token) throw new Error('Falta rotar el token');
      return next;
    },

    async workouts(access, page, signal) {
      const url = new URL('https://api.hevyapp.com/v1/workouts');
      url.search = new URLSearchParams({ page, pageSize });
      const response = await fetchImpl(url.href, {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + access },
        redirect: 'error',
        signal: options(signal).signal
      });
      if (response.status !== 200) {
        // Un corte al descartar el cuerpo no debe ocultar una revocación.
        await response.body?.cancel().catch(() => {});
        return { status: response.status };
      }
      return { status: 200, data: workoutPage(await response.json(), page) };
    }
  };
}

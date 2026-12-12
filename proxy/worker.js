/*
  MAISONV AI proxy: a Cloudflare Worker between maisonv.xyz and the OpenAI image API.

  OpenAI does not answer image requests sent straight from a web page, so the "Từ mockup"
  tool sends them here and this Worker forwards them to OpenAI.

  Secrets (Cloudflare dashboard > your Worker > Settings > Variables and Secrets, type Secret):
    OPENAI_API_KEY   your OpenAI API key. It stays on Cloudflare and is never sent to a browser.
    ACCESS_CODE      a long random code. The site sends this code instead of the key,
                     so only people who know the code can spend your OpenAI credit.
  Optional plain variables:
    ALLOWED_ORIGINS  sites allowed to call this Worker, comma separated.
                     Default: https://maisonv.xyz,https://www.maisonv.xyz
    ALLOW_OWN_KEY    "1" also lets visitors send their own OpenAI key (they pay for their own use).
                     Off by default, so the Worker cannot be used as an open relay.

  Only POST /v1/images/edits and POST /v1/images/generations are forwarded. Nothing is stored or logged.
*/

const DEFAULT_ORIGINS = 'https://maisonv.xyz,https://www.maisonv.xyz';
const PATHS = new Set(['/v1/images/edits', '/v1/images/generations']);
const MAX_BODY = 50 * 1024 * 1024; // OpenAI accepts images up to 50 MB

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Maisonv-Code',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function json(status, body, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

// errors use OpenAI's shape so the site reads them the same way
const fail = (status, code, message, headers) => json(status, { error: { code, message } }, headers);

// compares two strings without leaking how much of them matched
async function sameText(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const p = new Uint8Array(x), q = new Uint8Array(y);
  let d = 0;
  for (let i = 0; i < p.length; i++) d |= p[i] ^ q[i];
  return d === 0;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = String(env.ALLOWED_ORIGINS || DEFAULT_ORIGINS)
      .split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
    if (!allowed.includes(origin)) {
      return fail(403, 'origin_not_allowed', `This site (${origin || 'no origin'}) may not use this proxy.`, {});
    }
    const cors = corsHeaders(origin);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);
    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
      return json(200, {
        app: 'maisonv-ai-proxy',
        ok: true,
        storedKey: !!env.OPENAI_API_KEY,
        accessCode: !!env.ACCESS_CODE,
        ownKey: env.ALLOW_OWN_KEY === '1',
      }, cors);
    }
    if (request.method !== 'POST' || !PATHS.has(url.pathname)) {
      return fail(404, 'not_found', 'Only POST /v1/images/edits and /v1/images/generations are forwarded.', cors);
    }

    // who pays: the owner's stored key (with the access code) or the visitor's own key
    let key = '';
    const code = request.headers.get('X-Maisonv-Code') || '';
    const auth = request.headers.get('Authorization') || '';
    if (code) {
      if (!env.ACCESS_CODE || !env.OPENAI_API_KEY) {
        return fail(500, 'proxy_not_configured', 'The Worker needs both secrets: ACCESS_CODE and OPENAI_API_KEY.', cors);
      }
      if (!(await sameText(code, env.ACCESS_CODE))) return fail(401, 'bad_access_code', 'Wrong access code.', cors);
      key = env.OPENAI_API_KEY;
    } else if (/^Bearer\s+\S+$/.test(auth)) {
      if (env.ALLOW_OWN_KEY !== '1') return fail(401, 'own_key_disabled', 'This Worker only accepts its access code.', cors);
      key = auth.replace(/^Bearer\s+/, '');
    } else {
      return fail(401, 'missing_credentials', 'Send the access code (X-Maisonv-Code header) or an OpenAI key.', cors);
    }

    if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY) {
      return fail(413, 'too_large', 'The upload is larger than 50 MB.', cors);
    }
    const body = await request.arrayBuffer();
    if (body.byteLength > MAX_BODY) return fail(413, 'too_large', 'The upload is larger than 50 MB.', cors);

    let upstream;
    try {
      upstream = await fetch('https://api.openai.com' + url.pathname, {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + key,
          'Content-Type': request.headers.get('Content-Type') || 'application/octet-stream',
        },
        body,
      });
    } catch (e) {
      return fail(502, 'upstream_unreachable', 'Could not reach OpenAI from the Worker. Try again.', cors);
    }

    const headers = new Headers(cors);
    headers.set('Content-Type', upstream.headers.get('Content-Type') || 'application/json');
    headers.set('Cache-Control', 'no-store');
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};

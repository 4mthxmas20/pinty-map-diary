// Sign in with Google (OpenID Connect authorization code flow with PKCE).
// Only the server talks to Google; the browser just follows redirects.
const crypto = require('crypto');
const env = require('../config/env');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

const isConfigured = () => Boolean(env.googleClientId && env.googleClientSecret);

const randomToken = () => crypto.randomBytes(32).toString('base64url');
const pkceChallenge = (verifier) => crypto.createHash('sha256').update(verifier).digest('base64url');

// Builds the Google consent URL plus the one-time values to keep in the session
function startLogin(redirectUri) {
  const flow = { state: randomToken(), nonce: randomToken(), verifier: randomToken(), redirectUri };
  const params = new URLSearchParams({
    client_id: env.googleClientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: pkceChallenge(flow.verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return { url: `${AUTH_URL}?${params}`, flow };
}

function decodeJwtPayload(jwt) {
  const parts = String(jwt).split('.');
  if (parts.length !== 3) throw new Error('Malformed ID token');
  return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
}

// Checks the ID token claims. The token came straight from Google's token
// endpoint over TLS, so (per OpenID Connect Core 3.1.3.7) the TLS server
// check stands in for verifying its signature.
function checkClaims(claims, nonce, now = Date.now()) {
  if (!ISSUERS.includes(claims.iss)) throw new Error('Wrong issuer');
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(env.googleClientId)) throw new Error('Wrong audience');
  if (!(claims.exp * 1000 > now)) throw new Error('ID token expired');
  if (claims.nonce !== nonce) throw new Error('Nonce mismatch');
  if (!claims.sub) throw new Error('No subject');
  if (claims.email_verified !== true && claims.email_verified !== 'true') throw new Error('Email not verified');
  return {
    sub: String(claims.sub),
    email: String(claims.email || '').toLowerCase(),
    name: String(claims.name || claims.given_name || '').trim(),
  };
}

// Swaps the authorization code for the user's verified Google profile
async function finishLogin(code, flow) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.googleClientId,
      client_secret: env.googleClientSecret,
      redirect_uri: flow.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: flow.verifier,
    }),
  });
  if (!res.ok) throw new Error(`Token exchange failed (${res.status})`);
  const { id_token: idToken } = await res.json();
  return checkClaims(decodeJwtPayload(idToken), flow.nonce);
}

module.exports = { isConfigured, startLogin, finishLogin, checkClaims, decodeJwtPayload };

// Live updates through Ably (https://ably.com). The server publishes a small
// "something changed" message after each write, and browsers subscribe over
// Ably's Server-Sent Events endpoint with a short-lived, subscribe-only token.
// Without ABLY_API_KEY everything here is a no-op and browsers fall back to polling.
const env = require('../config/env');

const REST = 'https://rest.ably.io';
const TOKEN_TTL_MS = 60 * 60 * 1000;
const PUBLISH_TIMEOUT_MS = 4000;
const SERVER_CLIENT_ID = 'pinty-server';

// A real key looks like "appId.keyId:secret"
const isEnabled = () => /^[^\s.:]+\.[^\s.:]+:\S+$/.test(env.ablyApiKey);
const basicAuth = () => `Basic ${Buffer.from(env.ablyApiKey).toString('base64')}`;
const bearer = (token) => `Bearer ${Buffer.from(token).toString('base64')}`;

const sessionChannel = (sessionId) => `pinty:session:${sessionId}`;
const userChannel = (userId) => `pinty:user:${userId}`;

// Asks Ably for a token for clientId with the given capability, signed with the key
async function requestToken(clientId, capability) {
  const keyName = env.ablyApiKey.split(':')[0];
  const res = await fetch(`${REST}/keys/${encodeURIComponent(keyName)}/requestToken`, {
    method: 'POST',
    headers: { Authorization: basicAuth(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      keyName, timestamp: Date.now(), ttl: TOKEN_TTL_MS, clientId, capability: JSON.stringify(capability),
    }),
  });
  if (!res.ok) {
    // Say what is wrong without ever logging the secret: the key name (appId.keyId)
    // is not secret, and Ably's own message explains the refusal
    const hint = res.status === 404 ? ': the app id in ABLY_API_KEY was not found, check the whole key was copied'
      : res.status === 401 ? ': ABLY_API_KEY was rejected, check the secret after the colon' : '';
    const ably = await res.json().then((b) => b?.error?.message).catch(() => null);
    const extra = env.ablyApiKeyHadExtra ? ', extra characters around the key were ignored' : '';
    throw new Error(`Ably token request failed (${res.status})${hint} [key ${keyName}${extra}]${ably ? ` Ably says: ${ably}` : ''}`);
  }
  const { token, expires } = await res.json();
  return { token, expires };
}

// The server publishes as an identified client ("pinty-server"): Ably apps can
// refuse anonymous publishes ("requires an identified client"), and a key on
// its own is anonymous. The token is reused until shortly before it expires.
// Publishes that start together share one token request (kept synchronously,
// so concurrent callers never race to request their own).
let serverToken = null;   // Promise of the token string
let serverTokenExpires = 0; // known once the request has succeeded
function publishToken({ fresh = false } = {}) {
  const stale = serverTokenExpires && serverTokenExpires - 60_000 < Date.now();
  if (fresh || !serverToken || stale) {
    serverTokenExpires = 0;
    serverToken = requestToken(SERVER_CLIENT_ID, { 'pinty:*': ['publish'] }).then(
      ({ token, expires }) => { serverTokenExpires = expires; return token; },
      (err) => { serverToken = null; throw err; },
    );
  }
  return serverToken;
}
const forgetServerToken = () => { serverToken = null; serverTokenExpires = 0; };

// Best effort: a failed publish must never fail the user's write, and clients
// also poll slowly as a safety net. Awaited (with a timeout) because a
// serverless function may be frozen as soon as the response is sent.
async function publish(channels, name, data = {}) {
  if (!isEnabled()) return;
  const body = JSON.stringify({ name, data: JSON.stringify(data) });
  const send = async (channel) => {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), PUBLISH_TIMEOUT_MS);
      try {
        const token = await publishToken({ fresh: attempt > 1 });
        const res = await fetch(`${REST}/channels/${encodeURIComponent(channel)}/messages`, {
          method: 'POST',
          headers: { Authorization: bearer(token), 'Content-Type': 'application/json' },
          body,
          signal: controller.signal,
        });
        if (res.ok) return;
        // Ably answered with an error: say which (never the key)
        const ably = await res.json().then((b) => b?.error?.message).catch(() => null);
        console.warn(`Realtime publish to ${channel} failed (${res.status})${ably ? `: ${ably}` : ''}`);
        // An expired or revoked token is worth one retry with a fresh one; other client errors are not
        if (res.status < 500 && res.status !== 401) return;
      } catch (err) {
        console.warn(`Realtime publish to ${channel} failed:`, err.message);
      } finally {
        clearTimeout(timer);
      }
    }
  };
  await Promise.all([].concat(channels).map(send));
}

// A short-lived token for a browser: subscribe to the given channels, and also
// publish to publishChannels (shared boards stream pen points browser to browser)
async function subscribeToken(userId, channels, publishChannels = []) {
  if (!isEnabled()) return null;
  const capability = Object.fromEntries(channels.map((c) => [c, publishChannels.includes(c) ? ['publish', 'subscribe'] : ['subscribe']]));
  const { token, expires } = await requestToken(String(userId), capability);
  return { token, expires, channels };
}

module.exports = {
  isEnabled, publish, subscribeToken, sessionChannel, userChannel, forgetServerToken,
};

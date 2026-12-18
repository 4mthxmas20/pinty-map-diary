require('dotenv').config({ quiet: true });

const nodeEnv = process.env.NODE_ENV || 'development';
const isTest = nodeEnv === 'test';

const env = {
  nodeEnv,
  isProduction: nodeEnv === 'production',
  isTest,
  port: Number(process.env.PORT) || 3000,
  databaseUrl: isTest ? require('../../tests/testDatabase').testDatabaseUrl() : process.env.DATABASE_URL,
  sessionSecret: process.env.SESSION_SECRET,
  // Login attempts per IP per 15 minutes; overridable so tests can exercise the limit
  // Sign in with Google is enabled only when both are set
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  // Public origin used to build the Google redirect URI (defaults to the request's own origin)
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/$/, ''),
  // Optional: live updates for dining sessions (https://ably.com); without it browsers poll
  // Only the appId.keyId:secret part: a key pasted on a phone can carry
  // invisible characters, quotes or line breaks around it
  ablyApiKey: (process.env.ABLY_API_KEY || '').match(/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+:[A-Za-z0-9_+/=.-]+/)?.[0] || '',
  ablyApiKeyHadExtra: Boolean(process.env.ABLY_API_KEY)
    && (process.env.ABLY_API_KEY.match(/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+:[A-Za-z0-9_+/=.-]+/)?.[0] || '') !== process.env.ABLY_API_KEY,
  authRateLimit: Number(process.env.AUTH_RATE_LIMIT) || (isTest ? 10000 : 100),
};

if (!env.databaseUrl) {
  throw new Error(`${isTest ? 'TEST_DATABASE_URL' : 'DATABASE_URL'} is not set`);
}
if (!env.sessionSecret) {
  if (env.isProduction) throw new Error('SESSION_SECRET is not set');
  env.sessionSecret = 'dev-only-insecure-secret';
}

module.exports = env;

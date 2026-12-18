// Vercel entry point. The front end in client/ is served by Vercel's CDN
// (vercel.json sets the same security headers Helmet sends), and every
// /api/* request is rewritten to this function, which runs the Express app.
module.exports = require('../server/src/app');

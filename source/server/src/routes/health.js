const express = require('express');
const { query } = require('../config/db');

const router = express.Router();

// Used by Render's health check and the smoke test: is the app up and can it reach the database?
router.get('/', async (req, res) => {
  try {
    await query('SELECT 1');
    res.json({ status: 'ok', database: 'ok' });
  } catch {
    res.status(503).json({ status: 'error', database: 'unreachable' });
  }
});

module.exports = router;

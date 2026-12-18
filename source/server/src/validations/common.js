const { param } = require('express-validator');

const CATEGORIES = ['food', 'cafe', 'study', 'outdoor', 'shopping', 'other'];

const idParam = (name) => param(name).isInt({ min: 1, max: 2147483647 }).withMessage('Must be a positive integer').toInt();

// The latest calendar date anywhere on Earth (UTC+14), so a visit "today" is never
// rejected because the server sits in an earlier time zone.
const latestToday = () => new Date(Date.now() + 14 * 60 * 60 * 1000).toISOString().slice(0, 10);

const notInFuture = (value) => {
  if (value > latestToday()) throw new Error('Visit date cannot be in the future');
  return true;
};

module.exports = { CATEGORIES, idParam, notInFuture };

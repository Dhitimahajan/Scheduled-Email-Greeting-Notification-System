require('dotenv').config({ quiet: true });
const winston = require('winston');
const { IANAZone } = require('luxon');
const log = winston.createLogger({
  level: process.env.NODE_ENV === 'test' ? 'error' : 'info',
  format: winston.format.combine(winston.format.timestamp(), winston.format.json()),
  transports: [new winston.transports.Console()],
});

function settings() {
  const env = process.env;
  for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'UNSUBSCRIBE_SECRET']) {
    if (!env[key] || env[key].length < 32)
      throw new Error('Configure ' + key + ' with at least 32 characters.');
  }
  const base = new URL(env.APP_BASE_URL || 'http://localhost:3000');
  if (env.NODE_ENV === 'production' && base.protocol !== 'https:')
    throw new Error('Set an HTTPS APP_BASE_URL.');
  const zone = env.DEFAULT_TIMEZONE || 'Asia/Kolkata';
  if (!IANAZone.isValidZone(zone)) throw new Error('Invalid DEFAULT_TIMEZONE.');
  return { base: base.origin, zone, production: env.NODE_ENV === 'production' };
}
module.exports = { settings, log };

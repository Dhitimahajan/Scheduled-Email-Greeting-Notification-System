// Verify the Atlas connection using the application's existing schemas. Never start cron or SMTP.
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const mongoose = require('mongoose');

async function main() {
  const env = dotenv.parse(fs.readFileSync(path.join(__dirname, '../.env.atlas')));
  if (!env.MONGODB_URI) throw new Error('URI_MISSING');
  if (env.JOBS_ENABLED !== 'false') throw new Error('JOBS_MUST_BE_DISABLED');
  let uri;
  try { uri = new URL(env.MONGODB_URI); } catch { throw new Error('URI_INVALID'); }
  const database = uri.pathname.slice(1);
  if (uri.protocol !== 'mongodb+srv:' || !uri.hostname.endsWith('.mongodb.net') ||
      !database || ['admin', 'local', 'config'].includes(database)) throw new Error('ATLAS_URI_REQUIRES_APP_DATABASE');
  for (const [key, value] of uri.searchParams) {
    const name = key.toLowerCase();
    if ((['tls','ssl'].includes(name) && value.toLowerCase() === 'false') ||
        (['tlsinsecure','tlsallowinvalidcertificates','tlsallowinvalidhostnames'].includes(name) && value.toLowerCase() === 'true')) {
      throw new Error('TLS_REQUIRED');
    }
  }

  Object.assign(process.env, env, { SMTP_USER: '', SMTP_PASS: '', JOBS_ENABLED: 'false' });
  const { connect, User, Contact, Template, Schedule, Job, EmailLog } = require('../src/models');
  await connect(env.MONGODB_URI);
  const db = mongoose.connection.db;
  await db.command({ ping: 1 });
  console.log('Atlas authenticated. Ping and application connection passed.');
  for (const Model of [User, Contact, Template, Schedule, Job, EmailLog]) {
    const indexes = await Model.collection.indexes();
    const diff = await Model.diffIndexes();
    if (diff.toCreate.length) throw new Error('EXPECTED_INDEX_MISSING');
    console.log(Model.collection.name + ': expected indexes verified (' + indexes.length + ' total, including _id).');
  }

  // Read via the same Mongoose session mechanism used by the scheduler, without creating any app records.
  await mongoose.connection.transaction(async session => {
    await Contact.findOne({}).select('_id').session(session).lean();
  });
  console.log('Transactional read passed.');
  try {
    const response = await db.admin().command({ connectionStatus: 1 });
    const roles = response.authInfo?.authenticatedUserRoles;
    if (!Array.isArray(roles) || !roles.length) {
      console.log('Database roles unavailable. Check Database Access in Atlas.');
    } else if (roles.length === 1 && roles[0].role === 'readWrite' && roles[0].db === db.databaseName) {
      console.log('Role check passed: readWrite on the application database only.');
    } else {
      console.log('Role scope needs review in Atlas. Expected only readWrite on the application database.');
      console.log('Reported roles: ' + roles.map(r => r.role + ' on ' + (r.db === db.databaseName ? 'application database' : 'other database')).join(', '));
    }
  } catch {
    console.log('Role introspection unavailable on this connection. Check assigned roles in Atlas Database Access.');
  }
  // Exercise the real Express health route on an ephemeral loopback port.
  const app = require('../src/app');
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    listener.once('error', reject);
  });
  try {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/health');
    const result = await response.json();
    if (!response.ok || result.data?.database !== 'connected' || result.data.smtpConfigured) {
      throw new Error('HEALTH_CHECK_FAILED');
    }
    console.log('Express health check passed with Atlas connected and SMTP disabled.');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

main().catch(err => {
  // Driver messages can include connection details. Emit only a known diagnostic or numeric code.
  const known = ['URI_MISSING','URI_INVALID','JOBS_MUST_BE_DISABLED','ATLAS_URI_REQUIRES_APP_DATABASE',
    'TLS_REQUIRED','EXPECTED_INDEX_MISSING','HEALTH_CHECK_FAILED'];
  const reason = known.includes(err.message) ? err.message : (err.name || 'Error') + (Number.isInteger(err.code) ? ' (code ' + err.code + ')' : '');
  console.error('Atlas verification stopped: ' + reason);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());

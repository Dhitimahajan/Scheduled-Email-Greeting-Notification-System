// Run a real, single-member MongoDB replica set on loopback. Data stays in .local across restarts.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { MongoMemoryReplSet } = require('mongodb-memory-server-core');
const root = path.join(__dirname, '..');
const local = path.join(root, '.local');
process.env.MONGOMS_DOWNLOAD_DIR ||= path.join(local, 'binaries');
async function main() {
  fs.mkdirSync(path.join(local, 'database'), { recursive: true });
  const secretPath = path.join(local, 'keys.env');
  if (!fs.existsSync(secretPath)) {
    const names = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'UNSUBSCRIBE_SECRET'];
    fs.writeFileSync(
      secretPath,
      names.map((n) => n + '=' + crypto.randomBytes(48).toString('hex')).join('\n'),
      { flag: 'wx', mode: 0o600 },
    );
  }
  require('dotenv').config({ path: path.join(root, '.env'), quiet: true });
  const keys = require('dotenv').parse(fs.readFileSync(secretPath));
  for (const [name, value] of Object.entries(keys)) {
    if (!process.env[name]) process.env[name] = value;
  }
  // MongoDB persists its member address. Reuse that port when reopening this data directory.
  const uriPath = path.join(local, 'uri.txt');
  const port = fs.existsSync(uriPath) ? Number(new URL(fs.readFileSync(uriPath, 'utf8')).port) : 27181;
  const db = await MongoMemoryReplSet.create({
    binary: { version: '8.0.16' },
    instanceOpts: [{ dbPath: path.join(local, 'database'), port, portGeneration: false }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  process.env.MONGODB_URI = db.getUri('greetings');
  fs.writeFileSync(uriPath, process.env.MONGODB_URI);
  const pidPath = path.join(local, 'runner.pid');
  const stopPath = path.join(local, 'stop-' + process.pid);
  try {
    const stop = await require('../src/server').run(async () => {
      fs.unwatchFile(stopPath);
      await db.stop({ doCleanup: false });
      fs.rmSync(stopPath, { force: true });
      fs.rmSync(pidPath, { force: true });
    });
    fs.writeFileSync(pidPath, String(process.pid));
    fs.watchFile(stopPath, { interval: 500 }, (stat) => {
      if (stat.nlink) void stop();
    });
  } catch (err) {
    await db.stop({ doCleanup: false });
    throw err;
  }
}
async function stopLocal() {
  const pid = fs.readFileSync(path.join(local, 'runner.pid'), 'utf8').trim();
  if (!/^\d+$/.test(pid)) throw new Error('Invalid local process ID.');
  process.kill(Number(pid), 0);
  fs.writeFileSync(path.join(local, 'stop-' + pid), '');
  console.log('Local shutdown requested.');
}
(process.argv.includes('--stop') ? stopLocal() : main()).catch((err) => {
  console.error('Local startup failed:', err.name === 'Error' ? err.message : err.name);
  process.exit(1);
});

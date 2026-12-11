const { settings, log } = require('./config');
const mongoose = require('mongoose');
const cron = require('node-cron');
const { connect } = require('./models');
const { tick } = require('./jobs/scheduler');
const { transport, batch } = require('./jobs/emailWorker');
const app = require('./app');
async function start() {
  settings();
  await connect(process.env.MONGODB_URI);
  log.info('Database connected and indexes ready');
  const tasks = [],
    running = new Set();
  const tasksEnabled = process.env.JOBS_ENABLED !== 'false';
  const smtp = tasksEnabled ? transport() : null;
  if (tasksEnabled && !smtp)
    log.warn('Mailtrap sandbox credentials missing. Deliveries will stay queued.');
  function periodic(expression, action, name) {
    const execute = () => {
      const pending = action()
        .catch((err) => log.error(name + ' failed', { errorType: err.name }))
        .finally(() => running.delete(pending));
      running.add(pending);
      return pending;
    };
    tasks.push(cron.schedule(expression, execute, { noOverlap: true }));
  }
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(
      Number(process.env.PORT || 3000),
      process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1',
      () => resolve(listener),
    );
    listener.once('error', reject);
  });
  if (tasksEnabled) {
    periodic('* * * * *', tick, 'Scheduler');
    if (smtp) periodic('*/5 * * * * *', () => batch(smtp), 'Worker');
  }
  log.info('Listening', { port: server.address().port });
  return async () => {
    for (const task of tasks) await task.stop();
    await new Promise((resolve) => server.close(resolve));
    await Promise.allSettled([...running]);
    smtp?.close();
    await mongoose.disconnect();
  };
}
async function run(afterClose) {
  const close = await start();
  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    await close();
    if (afterClose) await afterClose();
  }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  return stop;
}
if (require.main === module)
  run().catch((err) => {
    log.error('Startup failed', { reason: err.name === 'Error' ? err.message : err.name });
    process.exit(1);
  });
module.exports = { run };

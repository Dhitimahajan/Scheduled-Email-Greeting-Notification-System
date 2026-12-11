const nodemailer = require('nodemailer');
const { randomUUID } = require('crypto');
const { Job, Contact, EmailLog, transaction } = require('../models');
const { outgoing } = require('../services/messages');
const { log } = require('../config');
const delays = [1, 5, 15];
const maxAttempts = delays.length + 1;
function transport() {
  const env = process.env;
  if (!env.SMTP_USER || !env.SMTP_PASS) return null;
  if ((env.SMTP_HOST || 'sandbox.smtp.mailtrap.io') !== 'sandbox.smtp.mailtrap.io')
    throw new Error('Use the Mailtrap sandbox SMTP host.');
  return nodemailer.createTransport({
    host: 'sandbox.smtp.mailtrap.io',
    port: Number(env.SMTP_PORT || 2525),
    secure: env.SMTP_SECURE === 'true',
    requireTLS: env.SMTP_SECURE !== 'true',
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}
const logKey = (job) => ({ scheduleId: job.scheduleId, contactId: job.contactId, runDate: job.runDate });
async function claim(now, userId) {
  return transaction(async (session) => {
    const job = await Job.findOneAndUpdate(
      {
        ...(userId ? { userId } : {}),
        $or: [
          { status: { $in: ['queued', 'retrying'] }, nextAttemptAt: { $lte: now } },
          { status: 'processing', lockUntil: { $lte: now } },
        ],
      },
      { $set: { status: 'processing', lockOwner: randomUUID(), lockUntil: new Date(+now + 120000) } },
      { returnDocument: 'after', sort: { nextAttemptAt: 1, _id: 1 }, session },
    );
    if (!job) return null;
    const logEntry = await EmailLog.findOne(logKey(job)).session(session);
    const last = logEntry.attemptHistory.at(-1);
    if (last?.status === 'processing') {
      last.status = 'uncertain';
      last.error = 'Worker stopped before confirming the SMTP result.';
      await logEntry.save({ session });
    }
    return job;
  });
}
async function finish(job, status, error = '', details = {}) {
  await transaction(async (session) => {
    const update = { status, lockOwner: null, lockUntil: null, lastError: error };
    if (status === 'retrying')
      update.nextAttemptAt = new Date(Date.now() + delays[job.attempts - 1] * 60000);
    const result = await Job.updateOne(
      { _id: job._id, lockOwner: job.lockOwner },
      { $set: update },
      { session },
    );
    if (!result.matchedCount) return;
    const entry = await EmailLog.findOne(logKey(job)).session(session);
    entry.status = status === 'retrying' ? 'queued' : status;
    entry.error = error;
    Object.assign(entry, details);
    if (status === 'sent') entry.sentAt = new Date();
    const last = entry.attemptHistory.at(-1);
    if (last?.status === 'processing') {
      last.status = status === 'retrying' ? 'failed' : status;
      last.error = error;
    }
    await entry.save({ session });
  });
}
async function deliver(job, smtp) {
  const contact = await Contact.findOne({ _id: job.contactId, userId: job.userId }).lean();
  if (!contact || contact.unsubscribed)
    return finish(job, 'skipped', 'Contact removed or unsubscribed.');
  if (job.attempts >= maxAttempts)
    return finish(job, 'failed', 'Attempt limit reached following an interrupted delivery.');
  const mail = outgoing(job.message, contact, job.timezone, job.runDate);
  const started = await transaction(async (session) => {
    const changed = await Job.updateOne(
      { _id: job._id, lockOwner: job.lockOwner },
      { $inc: { attempts: 1 } },
      { session },
    );
    if (!changed.matchedCount) return false;
    await EmailLog.updateOne(
      logKey(job),
      {
        $set: { email: contact.email, name: contact.name, subject: mail.subject },
        $inc: { attempts: 1 },
        $push: { attemptHistory: { at: new Date(), status: 'processing' } },
      },
      { session },
    );
    return true;
  });
  if (!started) return;
  job.attempts++;
  try {
    const result = await smtp.sendMail(mail);
    if (!result.accepted?.length) throw Object.assign(new Error('Rejected'), { responseCode: 550 });
  } catch (err) {
    const code = Number(err.responseCode);
    const error = Number.isInteger(code) ? 'SMTP response ' + code : 'SMTP connection or delivery error';
    const status = job.attempts >= maxAttempts || (code >= 500 && code < 600) ? 'failed' : 'retrying';
    await finish(job, status, error);
    log.warn('Delivery attempt failed', { job: String(job._id), attempt: job.attempts, status });
    return;
  }
  // An SMTP acceptance and a MongoDB commit cannot be made atomic.
  await finish(job, 'sent');
}
async function batch(smtp, userId) {
  if (!smtp) return 0;
  let count = 0;
  for (; count < 50; count++) {
    const job = await claim(new Date(), userId);
    if (!job) break;
    await deliver(job, smtp);
  }
  if (count) log.info('Worker batch finished', { count });
  return count;
}
module.exports = { transport, batch, delays, maxAttempts };

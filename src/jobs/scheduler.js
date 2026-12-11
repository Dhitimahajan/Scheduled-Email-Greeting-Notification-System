const { randomUUID } = require('crypto');
const { DateTime } = require('luxon');
const { Schedule, Contact, Template, Job, EmailLog, transaction } = require('../models');
const { occurrence, localDay } = require('../services/timing');
const { log } = require('../config');
const lease = () => new Date(Date.now() + 120000);
async function acquire(now, owner, userId) {
  return transaction(async (session) => {
    const doc = await Schedule.findOne({
      ...(userId ? { userId } : {}),
      $and: [
        { $or: [{ lockUntil: null }, { lockUntil: { $lte: now } }] },
        {
          $or: [
            { 'manual.runAt': { $type: 'date' } },
            { isActive: true, nextRunAt: { $lte: now, $ne: null } },
          ],
        },
      ],
    })
      .sort({ nextRunAt: 1 })
      .session(session);
    if (!doc) return null;
    doc.lockUntil = lease();
    doc.lockOwner = owner;
    if (!doc.occurrence) doc.occurrence = doc.manual?.runAt || occurrence(doc, now, true);
    return doc.save({ session });
  });
}
function eligible(schedule) {
  const where = { userId: schedule.userId, unsubscribed: false };
  if (schedule.type === 'birthday')
    where.birthday = { $regex: localDay(schedule.occurrence, schedule.timezone).slice(4) + '$' };
  if (schedule.recipientFilter.mode === 'group') where.group = schedule.recipientFilter.group;
  if (schedule.recipientFilter.mode === 'specific')
    where._id = { $in: schedule.recipientFilter.contactIds };
  return where;
}
async function enqueue(schedule, owner, now) {
  const message = await Template.findById(schedule.templateId)
    .select('name subject body contentFormat -_id')
    .lean();
  if (!message) throw new Error('Template unavailable');
  const runDate = schedule.occurrence;
  const where = eligible(schedule);
  // Once a local birthday has passed, skip its missed run instead of sending a belated greeting.
  const expiredBirthday =
    schedule.type === 'birthday' &&
    localDay(runDate, schedule.timezone) !== localDay(now, schedule.timezone);
  let after,
    queued = 0;
  while (!expiredBirthday) {
    const contacts = await Contact.find(after ? { $and: [where, { _id: { $gt: after } }] } : where)
      .sort({ _id: 1 })
      .limit(250)
      .lean();
    if (!contacts.length) break;
    const count = await transaction(async (session) => {
      const lock = await Schedule.updateOne(
        { _id: schedule._id, lockOwner: owner },
        { $set: { lockUntil: lease() } },
        { session },
      );
      if (!lock.matchedCount) throw new Error('Lease lost');
      const jobs = [],
        logs = [];
      for (const contact of contacts) {
        const key = { scheduleId: schedule._id, contactId: contact._id, runDate };
        const common = { ...key, userId: schedule.userId, status: 'queued', attempts: 0 };
        const job = { ...common, message, timezone: schedule.timezone, nextAttemptAt: new Date() };
        let filter = key;
        if (schedule.type === 'birthday') {
          job.birthdayYear = DateTime.fromJSDate(runDate, { zone: schedule.timezone }).year;
          filter = { userId: schedule.userId, contactId: contact._id, birthdayYear: job.birthdayYear };
        }
        jobs.push({ updateOne: { filter, update: { $setOnInsert: job }, upsert: true } });
        logs.push({
          updateOne: {
            filter: key,
            update: {
              $setOnInsert: {
                ...common,
                email: contact.email,
                name: contact.name,
                templateName: message.name,
                subject: message.subject,
              },
            },
            upsert: true,
          },
        });
      }
      const inserted = await Job.bulkWrite(jobs, { session });
      // Both records commit together. A replay only creates logs for genuinely new jobs.
      const newLogs = Object.keys(inserted.upsertedIds).map((i) => logs[Number(i)]);
      if (newLogs.length) await EmailLog.bulkWrite(newLogs, { session });
      return inserted.upsertedCount;
    });
    after = contacts[contacts.length - 1]._id;
    queued += count;
  }
  const update = { lockUntil: null, lockOwner: null, occurrence: null };
  if (schedule.manual?.runAt && +schedule.manual.runAt === +runDate) {
    update.manual = null;
    update.lastManualAt = runDate;
  } else {
    update.lastRunAt = runDate;
    update.isActive = schedule.type !== 'one-time';
    update.nextRunAt = update.isActive
      ? occurrence(schedule, new Date(Math.max(Date.now(), +runDate)))
      : null;
  }
  await Schedule.updateOne({ _id: schedule._id, lockOwner: owner }, { $set: update });
  log.info('Occurrence queued', { schedule: String(schedule._id), queued });
}
async function tick(now = new Date(), userId) {
  for (let i = 0; i < 100; i++) {
    const owner = randomUUID();
    const schedule = await acquire(now, owner, userId);
    if (!schedule) break;
    try {
      await enqueue(schedule, owner, now);
    } catch (err) {
      log.error('Queue creation interrupted; occurrence will be reclaimed', {
        schedule: String(schedule._id),
        errorType: err.name,
      });
    }
  }
}
module.exports = { tick };

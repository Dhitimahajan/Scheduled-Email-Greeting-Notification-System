const router = require('express').Router();
const { Joi, validate, owned, objectId, ok, fail } = require('../http');
const { Schedule, Template, Contact, EmailLog, transaction } = require('../models');
const { settings } = require('../config');
const { occurrence } = require('../services/timing');
const { randomUUID } = require('crypto');
const time = Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/);
const zone = Joi.string()
  .max(80)
  .default(() => settings().zone);
const fields = {
  type: Joi.string().valid('daily', 'weekly', 'one-time').required(),
  templateId: objectId.required(),
  timezone: zone,
  time: time.when('type', { is: 'one-time', then: Joi.optional(), otherwise: Joi.required() }),
  daysOfWeek: Joi.array()
    .items(Joi.number().integer().min(1).max(7))
    .unique()
    .max(7)
    .when('type', { is: 'weekly', then: Joi.array().min(1).required() }),
  sendAt: Joi.string().max(32).when('type', { is: 'one-time', then: Joi.required() }),
  recipientFilter: Joi.object({
    mode: Joi.string().valid('all', 'group', 'specific').required(),
    group: Joi.string().trim().max(100).when('mode', { is: 'group', then: Joi.required() }),
    contactIds: Joi.array()
      .items(objectId)
      .unique()
      .max(5000)
      .when('mode', { is: 'specific', then: Joi.array().min(1).required() }),
  }).default({ mode: 'all' }),
  isActive: Joi.boolean().default(true),
};
const ordinary = { type: { $ne: 'birthday' } };
async function reserveTemplate(userId, templateId, session) {
  // Writing the template serializes a simultaneous delete with a schedule edit.
  const found = await Template.updateOne(
    { _id: templateId, userId },
    { $inc: { revision: 1 } },
    { session },
  );
  if (!found.matchedCount) fail(404, 'Choose a template from your workspace.');
}
function guard(doc) {
  if (doc.lockUntil > new Date() || doc.manual?.runAt || doc.occurrence)
    fail(409, 'This run is being queued. Try again shortly.');
}
router.get('/', async (req, res) =>
  ok(
    res,
    await Schedule.find({ userId: req.user.id, ...ordinary })
      .select('-manualHistory -lockOwner')
      .sort({ createdAt: -1 }),
  ),
);
async function save(userId, id, body) {
  return transaction(async (session) => {
    const doc = id
      ? await Schedule.findOne({ _id: validate(objectId, id), userId, ...ordinary }).session(session)
      : new Schedule({ userId });
    if (!doc) fail(404, 'Schedule unavailable.');
    guard(doc);
    const previous = {};
    if (id) {
      const raw = doc.toObject();
      for (const key of Object.keys(fields)) if (raw[key] != null) previous[key] = raw[key];
      previous.templateId = String(doc.templateId);
      previous.recipientFilter.contactIds = (previous.recipientFilter.contactIds || []).map(String);
    }
    const data = validate(Joi.object(fields), { ...previous, ...body });
    await reserveTemplate(userId, data.templateId, session);
    if (data.recipientFilter.mode === 'specific') {
      const ids = data.recipientFilter.contactIds;
      if ((await Contact.countDocuments({ userId, _id: { $in: ids } }).session(session)) !== ids.length)
        fail(400, 'Choose contacts from your workspace.');
    }
    // Pausing a completed one-time run is harmless. Re-enabling it requires a future date.
    const next = occurrence(data, data.isActive ? new Date() : new Date(0));
    doc.set(data);
    doc.nextRunAt = data.isActive ? next : null;
    await doc.save({ session });
    return doc;
  });
}
router.post('/', async (req, res) =>
  ok(res, await save(req.user.id, null, req.body), 'Schedule created.', 201),
);
router.patch('/:id', async (req, res) => ok(res, await save(req.user.id, req.params.id, req.body)));
router.delete('/:id', async (req, res) => {
  await transaction(async (session) => {
    const doc = await Schedule.findOne({
      _id: validate(objectId, req.params.id),
      userId: req.user.id,
      ...ordinary,
    }).session(session);
    if (!doc) fail(404, 'Schedule unavailable.');
    guard(doc);
    await doc.deleteOne({ session });
  });
  ok(res, null, 'Schedule deleted. Previously queued deliveries retain their history.');
});
router.post('/:id/send-now', async (req, res) => {
  const key = validate(Joi.string().guid(), req.get('Idempotency-Key') || randomUUID());
  const result = await transaction(async (session) => {
    const doc = await Schedule.findOne({
      _id: validate(objectId, req.params.id),
      userId: req.user.id,
      ...ordinary,
    }).session(session);
    if (!doc) fail(404, 'Schedule unavailable.');
    const prior = doc.manualHistory.find((entry) => entry.key === key);
    if (prior) return prior.runAt;
    guard(doc);
    let runAt = new Date();
    if (+runAt === +doc.nextRunAt || +runAt === +doc.lastRunAt || +runAt === +doc.lastManualAt)
      runAt = new Date(+runAt + 1);
    doc.manual = { key, runAt };
    doc.manualHistory = [...doc.manualHistory.slice(-31), { key, runAt }];
    await doc.save({ session });
    return runAt;
  });
  ok(res, { runAt: result }, 'Immediate run requested.', 202);
});
router.get('/:id/stats', async (req, res) => {
  const doc = await owned(Schedule, req.user.id, req.params.id);
  const dates = [doc.lastRunAt, doc.lastManualAt, doc.manual?.runAt, doc.occurrence].filter(Boolean);
  const runDate = dates.length ? new Date(Math.max(...dates.map(Number))) : null;
  const stats = { sent: 0, failed: 0, pending: 0, skipped: 0, total: 0, runDate };
  if (runDate)
    for (const row of await EmailLog.aggregate([
      { $match: { scheduleId: doc._id, runDate } },
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ])) {
      stats[row._id === 'queued' ? 'pending' : row._id] = row.n;
      stats.total += row.n;
    }
  ok(res, stats);
});
module.exports = { router, time, zone, reserveTemplate, guard };

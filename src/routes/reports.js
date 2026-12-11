const router = require('express').Router();
const jwt = require('jsonwebtoken');
const { DateTime } = require('luxon');
const { Schedule, Contact, EmailLog, User, transaction } = require('../models');
const { Joi, objectId, validate, paging, paginate, literalSearch, ok, fail, admin } = require('../http');
const { guard, time, zone, reserveTemplate } = require('./schedules');
const { occurrence, localDay } = require('../services/timing');
const { settings } = require('../config');
const todayAt = (zone) => DateTime.now().setZone(zone).startOf('day');
async function birthdaySettings(userId) {
  return Schedule.findOne({ userId, type: 'birthday' }).lean();
}
router.get('/birthdays/settings', async (req, res) => ok(res, await birthdaySettings(req.user.id)));
router.patch('/birthdays/settings', async (req, res) => {
  const body = validate(
    Joi.object({
      isActive: Joi.boolean().required(),
      templateId: objectId.required(),
      time: time.required(),
      timezone: zone,
    }),
    req.body,
  );
  const next = occurrence({ ...body, type: 'birthday' });
  const doc = await transaction(async (session) => {
    const doc = await Schedule.findOne({ userId: req.user.id, type: 'birthday' }).session(session);
    guard(doc);
    await reserveTemplate(req.user.id, body.templateId, session);
    doc.set({ ...body, nextRunAt: body.isActive ? next : null });
    return doc.save({ session });
  });
  ok(res, doc, 'Birthday settings saved.');
});
router.get('/birthdays/today', async (req, res) => {
  const prefs = await birthdaySettings(req.user.id),
    today = todayAt(prefs.timezone);
  const contacts = await Contact.find({
    userId: req.user.id,
    unsubscribed: false,
    birthday: { $regex: today.toISODate().slice(4) + '$' },
  })
    .sort({ name: 1 })
    .lean();
  const logs = await EmailLog.find({
    scheduleId: prefs._id,
    runDate: { $gte: today.toJSDate(), $lt: today.plus({ days: 1 }).toJSDate() },
  }).lean();
  const statuses = new Map(logs.map((row) => [String(row.contactId), row.status]));
  ok(
    res,
    contacts.map((row) => ({ ...row, status: statuses.get(String(row._id)) || 'No delivery queued' })),
  );
});
async function logs(req, res, system) {
  const q = validate(
    Joi.object({
      ...paging,
      schedule: objectId,
      status: Joi.string().valid('sent', 'queued', 'failed', 'skipped'),
      date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/),
      search: Joi.string().trim().max(100),
      userId: system ? objectId : Joi.forbidden(),
    }),
    req.query,
  );
  const where = system ? {} : { userId: req.user.id };
  if (q.userId) where.userId = new (require('mongoose').Types.ObjectId)(q.userId);
  if (q.schedule) where.scheduleId = new (require('mongoose').Types.ObjectId)(q.schedule);
  if (q.date) {
    const day = DateTime.fromISO(q.date, { zone: settings().zone });
    if (!day.isValid) fail(400, 'Invalid date.');
    where.runDate = { $gte: day.toJSDate(), $lt: day.plus({ days: 1 }).toJSDate() };
  }
  if (q.search)
    where.$or = ['email', 'subject', 'name', 'templateName'].map((k) => ({
      [k]: literalSearch(q.search),
    }));
  const counts = { all: 0, sent: 0, queued: 0, failed: 0, skipped: 0 };
  for (const row of await EmailLog.aggregate([
    { $match: where },
    { $group: { _id: '$status', n: { $sum: 1 } } },
  ])) {
    counts[row._id] = row.n;
    counts.all += row.n;
  }
  if (q.status) where.status = q.status;
  const page = await paginate(EmailLog, where, q, '', { runDate: -1, _id: -1 });
  if (system) {
    const owners = await User.find({ _id: { $in: page.items.map((row) => row.userId) } })
      .select('email')
      .lean();
    const names = new Map(owners.map((u) => [String(u._id), u.email]));
    for (const row of page.items) row.ownerEmail = names.get(String(row.userId));
  }
  ok(res, { ...page, counts });
}
router.get('/logs', (req, res) => logs(req, res, false));
router.get('/admin/logs', admin, (req, res) => logs(req, res, true));
router.get('/admin/users', admin, async (req, res) => {
  const q = validate(Joi.object({ ...paging, search: Joi.string().trim().max(100) }), req.query);
  const where = q.search
    ? { $or: ['name', 'email'].map((k) => ({ [k]: literalSearch(q.search) })) }
    : {};
  ok(res, await paginate(User, where, q, 'name email role createdAt'));
});
async function summary(userId) {
  const scope = userId ? { userId } : {};
  const today = todayAt(settings().zone);
  const day = { $gte: today.toJSDate(), $lt: today.plus({ days: 1 }).toJSDate() };
  const [contacts, active, sent, failed, pending, upcoming] = await Promise.all([
    Contact.countDocuments(scope),
    Schedule.countDocuments({ ...scope, isActive: true }),
    EmailLog.countDocuments({ ...scope, status: 'sent', ...(userId ? { sentAt: day } : {}) }),
    EmailLog.countDocuments({ ...scope, status: 'failed', ...(userId ? { updatedAt: day } : {}) }),
    EmailLog.countDocuments({ ...scope, status: 'queued' }),
    Schedule.find({ ...scope, isActive: true })
      .sort({ nextRunAt: 1 })
      .limit(6)
      .populate({ path: 'templateId', model: 'Template', select: 'name' })
      .lean(),
  ]);
  return { contacts, active, sent, failed, pending, upcoming };
}
router.get('/dashboard', async (req, res) => {
  const prefs = await birthdaySettings(req.user.id);
  const birthdays = await Contact.countDocuments({
    userId: req.user.id,
    unsubscribed: false,
    birthday: { $regex: localDay(new Date(), prefs.timezone).slice(4) + '$' },
  });
  ok(res, { ...(await summary(req.user.id)), birthdays });
});
router.get('/admin/summary', admin, async (req, res) =>
  ok(res, { ...(await summary(null)), users: await User.countDocuments() }),
);
async function unsubscribe(req, res) {
  let token;
  try {
    token = jwt.verify(req.params.token, process.env.UNSUBSCRIBE_SECRET, {
      algorithms: ['HS256'],
      audience: 'unsubscribe',
    });
  } catch {
    return res.status(400).type('text').send('This unsubscribe link is invalid.');
  }
  await Contact.updateOne({ _id: validate(objectId, token.sub) }, { $set: { unsubscribed: true } });
  res
    .type('html')
    .send(
      '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/css/style.css"><title>Unsubscribed</title><main class="standalone"><h1>Unsubscribed</h1><p>You will no longer receive greetings from this workspace.</p></main></html>',
    );
}
module.exports = { router, unsubscribe };

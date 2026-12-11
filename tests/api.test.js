const crypto = require('crypto'),
  path = require('path');
for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'UNSUBSCRIBE_SECRET'])
  process.env[key] = crypto.randomBytes(32).toString('hex');
process.env.JOBS_ENABLED = 'false';
process.env.MONGOMS_DOWNLOAD_DIR ||= path.join(__dirname, '../.local/binaries');
const { MongoMemoryReplSet } = require('mongodb-memory-server-core');
const mongoose = require('mongoose'),
  request = require('supertest');
const app = require('../src/app');
const { connect, User, Contact, Template, Schedule, Job, EmailLog } = require('../src/models');
const { tick } = require('../src/jobs/scheduler');
const { batch } = require('../src/jobs/emailWorker');
const { outgoing } = require('../src/services/messages');
const { DateTime } = require('luxon');
jest.setTimeout(180000);
let database, user, token, template;
const account = { name: 'Test Reader', email: 'reader@example.com', password: 'Example123' };
const call = (method, url, t = token) =>
  request(app)
    [method](url)
    .set('Authorization', 'Bearer ' + t);
beforeAll(async () => {
  database = await MongoMemoryReplSet.create({
    binary: { version: '8.0.16' },
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  await connect(database.getUri('isolated_tests'));
  await request(app).post('/auth/signup').send(account).expect(201);
  const login = await request(app)
    .post('/auth/login')
    .send({ email: account.email, password: account.password })
    .expect(200);
  token = login.body.data.accessToken;
  user = await User.findOne({ email: account.email });
  template = await Template.findOne({ userId: user.id, name: 'Good Morning' });
});
afterAll(async () => {
  await mongoose.disconnect();
  if (database) await database.stop();
});
beforeEach(async () => {
  await Promise.all([
    Contact.deleteMany({}),
    Schedule.deleteMany({ type: { $ne: 'birthday' } }),
    EmailLog.deleteMany({}),
    Job.deleteMany({}),
  ]);
});
test('signup creates a hashed user and four personal templates', async () => {
  const saved = await User.findById(user.id).select('+passwordHash');
  expect(saved.passwordHash).toMatch(/^\$2/);
  expect(await Template.countDocuments({ userId: user.id })).toBe(4);
  const response = await call('get', '/auth/me').expect(200);
  expect(response.body.data.passwordHash).toBeUndefined();
});
test('duplicate signup returns conflict', async () => {
  await request(app)
    .post('/auth/signup')
    .send({ ...account, email: account.email.toUpperCase() })
    .expect(409);
});
test('signup rejects weak passwords and attempts to set role', async () => {
  await request(app)
    .post('/auth/signup')
    .send({ ...account, password: 'password' })
    .expect(400);
  await request(app)
    .post('/auth/signup')
    .send({ ...account, role: 'admin' })
    .expect(400);
});
test('valid login returns an access token and HttpOnly refresh cookie', async () => {
  const r = await request(app)
    .post('/auth/login')
    .send({ email: account.email, password: account.password })
    .expect(200);
  expect(r.body.data.accessToken).toBeTruthy();
  expect(r.headers['set-cookie'][0]).toContain('HttpOnly');
});
test('bad credentials and unauthorized admin role are rejected', async () => {
  await request(app).post('/auth/login').send({ email: account.email, password: 'wrong' }).expect(401);
  await request(app)
    .post('/auth/login')
    .send({ email: account.email, password: account.password, role: 'admin' })
    .expect(403);
});
test('private endpoints require authentication', async () => {
  await request(app).get('/contacts').expect(401);
  await call('get', '/admin/users').expect(403);
});
test('rotation invalidates the previous cookie; logout revokes its replacement', async () => {
  const r = await request(app)
    .post('/auth/login')
    .send({ email: account.email, password: account.password });
  const cookie = r.headers['set-cookie'][0].split(';')[0];
  const fresh = await request(app).post('/auth/refresh').set('Cookie', cookie).expect(200);
  await request(app).post('/auth/refresh').set('Cookie', cookie).expect(401);
  const next = fresh.headers['set-cookie'][0].split(';')[0];
  await request(app).post('/auth/logout').set('Cookie', next).expect(200);
  await request(app).post('/auth/refresh').set('Cookie', next).expect(401);
});
test('a contact owned by another user is inaccessible', async () => {
  const contact = await Contact.create({
    userId: new mongoose.Types.ObjectId(),
    email: 'other@example.com',
  });
  await call('patch', '/contacts/' + contact.id)
    .send({ name: 'Changed' })
    .expect(404);
});
test('bulk upload reports existing records, invalid rows and duplicate emails', async () => {
  const content = Buffer.from(
    'name,email\nFirst,first@example.com\nCopy,FIRST@example.com\nBroken,oops',
  );
  const upload = () => call('post', '/contacts/upload').attach('file', content, 'test.csv');
  expect((await upload()).body.data).toMatchObject({ total: 3, inserted: 1, duplicates: 1, invalid: 1 });
  expect((await upload()).body.data).toMatchObject({ inserted: 0, duplicates: 2 });
  expect((await call('get', '/contacts?search=first').expect(200)).body.data.total).toBe(1);
});
async function makeSchedule() {
  const result = await call('post', '/schedules')
    .send({
      type: 'daily',
      time: '09:00',
      templateId: template.id,
      timezone: 'UTC',
      recipientFilter: { mode: 'all' },
    })
    .expect(201);
  return result.body.data;
}
async function fixture() {
  const contact = await Contact.create({ userId: user.id, name: 'Alex', email: 'alex@example.com' });
  const s = await makeSchedule();
  await Schedule.updateOne({ _id: s._id }, { $set: { nextRunAt: new Date(Date.now() - 86400000) } });
  await tick();
  return { contact, s };
}
test('concurrent schedulers create one job and one log per recipient and occurrence', async () => {
  await Contact.create({ userId: user.id, email: 'ok@example.com' });
  await Contact.create({ userId: user.id, email: 'skip@example.com', unsubscribed: true });
  const s = await makeSchedule();
  await Schedule.updateOne({ _id: s._id }, { $set: { nextRunAt: new Date(Date.now() - 86400000) } });
  await Promise.all([tick(), tick()]);
  expect(await Job.countDocuments()).toBe(1);
  expect(await EmailLog.countDocuments()).toBe(1);
  const current = await Schedule.findById(s._id);
  expect(+current.nextRunAt).toBeGreaterThan(Date.now());
});
test('worker rechecks unsubscribe and skips without contacting SMTP', async () => {
  const { contact } = await fixture();
  await Contact.updateOne({ _id: contact.id }, { $set: { unsubscribed: true } });
  const smtp = { sendMail: jest.fn() };
  await batch(smtp);
  expect(smtp.sendMail).not.toHaveBeenCalled();
  expect((await EmailLog.findOne()).status).toBe('skipped');
});
test('temporary failure gets a retry, then acceptance is logged once', async () => {
  const { s } = await fixture();
  const smtp = {
    sendMail: jest
      .fn()
      .mockRejectedValueOnce({ responseCode: 421 })
      .mockResolvedValue({ accepted: ['alex@example.com'] }),
  };
  await batch(smtp);
  let entry = await Job.findOne();
  expect(entry.status).toBe('retrying');
  expect(+entry.nextAttemptAt).toBeGreaterThan(Date.now() + 50000);
  await Job.updateOne({ _id: entry.id }, { $set: { nextAttemptAt: new Date() } });
  await batch(smtp);
  await batch(smtp);
  const result = await EmailLog.findOne();
  expect(result.attemptHistory.map((a) => a.status)).toEqual(['failed', 'sent']);
  expect(smtp.sendMail).toHaveBeenCalledTimes(2);
  expect(smtp.sendMail.mock.calls[1][0].text).toContain('/unsubscribe/');
  expect((await call('get', '/schedules/' + s._id + '/stats')).body.data).toMatchObject({
    sent: 1,
    pending: 0,
    total: 1,
  });
});
test('worker stops after the last permitted attempt', async () => {
  await fixture();
  const smtp = { sendMail: jest.fn().mockRejectedValue({ responseCode: 450 }) };
  for (let n = 0; n < 5; n++) {
    await Job.updateMany({}, { $set: { nextAttemptAt: new Date() } });
    await batch(smtp);
  }
  expect((await EmailLog.findOne()).status).toBe('failed');
  expect(smtp.sendMail).toHaveBeenCalledTimes(4);
});
test('replayed send-now requests preserve the regular next run', async () => {
  const s = await makeSchedule(),
    key = crypto.randomUUID();
  const send = () => call('post', '/schedules/' + s._id + '/send-now').set('Idempotency-Key', key);
  const first = await send().expect(202);
  await tick();
  const second = await send().expect(202);
  expect(second.body.data.runAt).toBe(first.body.data.runAt);
  expect((await Schedule.findById(s._id)).nextRunAt.toISOString()).toBe(s.nextRunAt);
});
test('signed unsubscribe links are idempotent', async () => {
  const c = await Contact.create({ userId: user.id, email: 'demo@example.com' });
  const mail = outgoing(template, c, 'UTC', new Date());
  const link = new URL(mail.text.split(' ').at(-1));
  await request(app).get(link.pathname).expect(200);
  await request(app).get(link.pathname).expect(200);
  expect((await Contact.findById(c.id)).unsubscribed).toBe(true);
});
test('birthday runs ignore birth year and deduplicate across changed send times', async () => {
  const at = new Date('2026-12-10T12:00Z');
  await Contact.create({ userId: user.id, email: 'birthday@example.com', birthday: '1992-12-10' });
  await Contact.create({ userId: user.id, email: 'later@example.com', birthday: '1990-12-11' });
  const b = await Schedule.findOne({ userId: user.id, type: 'birthday' });
  for (const time of ['08:00', '09:00']) {
    await Schedule.updateOne(
      { _id: b.id },
      {
        $set: {
          isActive: true,
          time,
          timezone: 'UTC',
          nextRunAt: DateTime.fromISO('2026-12-10T' + time, { zone: 'utc' }).toJSDate(),
        },
      },
    );
    await tick(at);
  }
  expect(await Job.countDocuments()).toBe(1);
  expect(await EmailLog.countDocuments()).toBe(1);
  await Schedule.updateOne({ _id: b.id }, { $set: { isActive: false, nextRunAt: null } });
});

test('a replayed occurrence fills missing jobs without resetting existing delivery history', async () => {
  const { s } = await fixture();
  const original = await Job.findOne();
  await batch({ sendMail: jest.fn().mockResolvedValue({ accepted: ['alex@example.com'] }) });
  await Contact.create({ userId: user.id, email: 'second@example.com' });
  await Schedule.updateOne(
    { _id: s._id },
    {
      $set: {
        occurrence: original.runDate,
        nextRunAt: original.runDate,
        lockOwner: 'stopped-process',
        lockUntil: new Date(0),
      },
    },
  );
  await tick();
  expect(await Job.countDocuments()).toBe(2);
  expect(await EmailLog.countDocuments()).toBe(2);
  expect((await Job.findById(original.id)).status).toBe('sent');
});

test('expired processing leases record uncertainty and recover the pending delivery', async () => {
  await fixture();
  await Job.updateOne(
    {},
    {
      $set: { status: 'processing', attempts: 1, lockOwner: 'stopped-process', lockUntil: new Date(0) },
    },
  );
  await EmailLog.updateOne(
    {},
    { $set: { attempts: 1 }, $push: { attemptHistory: { status: 'processing', at: new Date() } } },
  );
  await batch({ sendMail: jest.fn().mockResolvedValue({ accepted: ['alex@example.com'] }) });
  const row = await EmailLog.findOne();
  expect(row.attemptHistory.map((item) => item.status)).toEqual(['uncertain', 'sent']);
  expect(row.attempts).toBe(2);
});

test('missing SMTP transport leaves a job queued with no attempts', async () => {
  await fixture();
  expect(await batch(null)).toBe(0);
  expect(await EmailLog.findOne()).toMatchObject({ status: 'queued', attempts: 0 });
});

test('a one-time occurrence deactivates after jobs have been persisted', async () => {
  const planned = DateTime.utc().plus({ minutes: 3 }).startOf('minute');
  await Contact.create({ userId: user.id, email: 'once@example.com' });
  const response = await call('post', '/schedules')
    .send({
      type: 'one-time',
      sendAt: planned.toFormat("yyyy-MM-dd'T'HH:mm"),
      timezone: 'UTC',
      templateId: template.id,
    })
    .expect(201);
  await tick(planned.plus({ seconds: 1 }).toJSDate());
  const schedule = await Schedule.findById(response.body.data._id);
  expect(schedule.isActive).toBe(false);
  expect(schedule.nextRunAt).toBeNull();
  expect(await Job.countDocuments({ scheduleId: schedule.id })).toBe(1);
});

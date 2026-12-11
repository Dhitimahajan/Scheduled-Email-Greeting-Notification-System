const mongoose = require('mongoose');
const { Schema } = mongoose;
const id = Schema.Types.ObjectId;
const requiredText = { type: String, required: true };
function model(name, fields, indexes = [], collection) {
  const schema = new Schema(fields, { timestamps: true, versionKey: false });
  for (const [keys, options] of indexes) schema.index(keys, options || {});
  return mongoose.model(name, schema, collection);
}
const User = model('User', {
  name: requiredText,
  email: { ...requiredText, unique: true },
  passwordHash: { ...requiredText, select: false },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
  sessions: { type: [{ _id: false, digest: String, expiresAt: Date }], select: false },
});
const Contact = model(
  'Contact',
  {
    userId: { type: id, required: true },
    name: String,
    email: requiredText,
    birthday: { type: String, default: '' },
    group: { type: String, default: '' },
    unsubscribed: { type: Boolean, default: false },
  },
  [[{ userId: 1, email: 1 }, { unique: true }]],
);
const Template = model('Template', {
  userId: { type: id, required: true, index: true },
  name: requiredText,
  subject: requiredText,
  body: requiredText,
  type: { type: String, enum: ['greeting', 'custom'] },
  contentFormat: { type: String, enum: ['text', 'html'] },
  revision: { type: Number, default: 0 },
});
const Schedule = model(
  'Schedule',
  {
    userId: { type: id, required: true, index: true },
    templateId: { type: id, required: true },
    type: { type: String, enum: ['daily', 'weekly', 'one-time', 'birthday'] },
    timezone: String,
    time: String,
    daysOfWeek: [Number],
    sendAt: String,
    recipientFilter: { mode: String, group: String, contactIds: [id] },
    isActive: Boolean,
    nextRunAt: Date,
    lastRunAt: Date,
    lastManualAt: Date,
    manual: { key: String, runAt: Date },
    manualHistory: [{ _id: false, key: String, runAt: Date }],
    occurrence: Date,
    lockOwner: String,
    lockUntil: Date,
  },
  [
    [{ isActive: 1, nextRunAt: 1 }],
    [
      { userId: 1, type: 1 },
      { unique: true, partialFilterExpression: { type: 'birthday' } },
    ],
  ],
);
const occurrenceIndex = [{ scheduleId: 1, contactId: 1, runDate: 1 }, { unique: true }];
const shared = {
  userId: id,
  scheduleId: id,
  contactId: id,
  runDate: Date,
  status: String,
  attempts: { type: Number, default: 0 },
};
const Job = model(
  'Job',
  {
    ...shared,
    timezone: String,
    message: { name: String, subject: String, body: String, contentFormat: String },
    birthdayYear: Number,
    nextAttemptAt: Date,
    lockOwner: String,
    lockUntil: Date,
    lastError: String,
  },
  [
    occurrenceIndex,
    [{ status: 1, nextAttemptAt: 1 }],
    [
      { userId: 1, contactId: 1, birthdayYear: 1 },
      { unique: true, partialFilterExpression: { birthdayYear: { $type: 'number' } } },
    ],
  ],
);
const EmailLog = model(
  'EmailLog',
  {
    ...shared,
    email: String,
    name: String,
    templateName: String,
    subject: String,
    sentAt: Date,
    error: String,
    attemptHistory: [{ _id: false, at: Date, status: String, error: String }],
  },
  [occurrenceIndex, [{ userId: 1, runDate: -1 }]],
  'email_logs',
);
async function connect(uri) {
  if (!uri) throw new Error('Set MONGODB_URI or run npm run local.');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 12000 });
  // Queue, log and session changes use transactions (Atlas or a local replica set).
  const topology = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!topology.setName && topology.msg !== 'isdbgrid')
    throw new Error('MongoDB must support transactions. Use Atlas or npm run local.');
  await Promise.all([User, Contact, Template, Schedule, Job, EmailLog].map((Model) => Model.init()));
}
module.exports = {
  User,
  Contact,
  Template,
  Schedule,
  Job,
  EmailLog,
  connect,
  transaction: (fn) => mongoose.connection.transaction(fn),
};

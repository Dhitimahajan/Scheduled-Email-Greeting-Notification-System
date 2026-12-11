const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { createHash, randomUUID } = require('crypto');
const { rateLimit } = require('express-rate-limit');
const { User, Template, Schedule, transaction } = require('../models');
const { Joi, validate, email, fail, ok, authenticate } = require('../http');
const { settings } = require('../config');
const { defaults } = require('../services/messages');
const router = express.Router();
const digest = (value) => createHash('sha256').update(value).digest('hex');
const cookie = () => ({
  path: '/auth',
  httpOnly: true,
  sameSite: 'strict',
  secure: settings().production,
});
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.method === 'POST' && req.get('origin') && req.get('origin') !== settings().base)
    fail(403, 'Origin does not match APP_BASE_URL.');
  next();
});
const limiter = rateLimit({
  windowMs: 60000,
  limit: 12,
  skipSuccessfulRequests: true,
  skip: () => process.env.NODE_ENV === 'test',
  handler: (req, res) =>
    res
      .status(429)
      .json({ success: false, data: null, message: 'Too many requests. Try again in one minute.' }),
});
router.post('/signup', limiter, async (req, res) => {
  const body = validate(
    Joi.object({
      name: Joi.string().trim().min(1).max(100).required(),
      email: email.required(),
      password: Joi.string().min(8).max(72, 'utf8').pattern(/[a-z]/i).pattern(/\d/).required(),
    }),
    req.body,
  );
  const passwordHash = await bcrypt.hash(body.password, 12);
  await transaction(async (session) => {
    const [user] = await User.create([{ name: body.name, email: body.email, passwordHash }], {
      session,
    });
    const templates = await Template.insertMany(
      defaults.map(([name, subject, text]) => ({
        userId: user._id,
        name,
        subject,
        body: text,
        type: 'greeting',
        contentFormat: 'text',
      })),
      { session },
    );
    await Schedule.create(
      [
        {
          userId: user._id,
          type: 'birthday',
          isActive: false,
          templateId: templates[3]._id,
          timezone: settings().zone,
          time: '08:00',
          recipientFilter: { mode: 'all' },
        },
      ],
      { session },
    );
  });
  ok(res, null, 'Account created. You can log in now.', 201);
});
async function issue(res, user, mode, previous) {
  const accessToken = jwt.sign({ mode }, process.env.JWT_ACCESS_SECRET, {
    subject: String(user._id),
    audience: 'workspace',
    expiresIn: process.env.JWT_ACCESS_EXPIRY || '15m',
  });
  const refresh = jwt.sign({ mode }, process.env.JWT_REFRESH_SECRET, {
    subject: String(user._id),
    audience: 'refresh',
    jwtid: randomUUID(),
    expiresIn: process.env.JWT_REFRESH_EXPIRY || '7d',
  });
  const expiresAt = new Date(jwt.decode(refresh).exp * 1000);
  const session = { digest: digest(refresh), expiresAt };
  if (previous) {
    const updated = await User.updateOne(
      { _id: user._id, 'sessions.digest': digest(previous) },
      { $set: { 'sessions.$': session } },
    );
    if (!updated.modifiedCount) fail(401, 'Refresh session expired.');
  } else {
    await User.updateOne({ _id: user._id }, { $push: { sessions: { $each: [session], $slice: -8 } } });
  }
  res.cookie('refresh', refresh, { ...cookie(), expires: expiresAt });
  ok(res, { accessToken, user: { id: user._id, name: user.name, email: user.email, role: mode } });
}
router.post('/login', limiter, async (req, res) => {
  const input = validate(
    Joi.object({
      email: email.required(),
      password: Joi.string().max(256).required(),
      role: Joi.string().valid('admin', 'user').default('user'),
    }),
    req.body,
  );
  const user = await User.findOne({ email: input.email }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash)))
    fail(401, 'Email or password is incorrect.');
  if (input.role === 'admin' && user.role !== 'admin')
    fail(403, 'Administrator access is unavailable for this account.');
  await issue(res, user, input.role);
});
router.post('/refresh', async (req, res) => {
  let token;
  try {
    token = jwt.verify(req.cookies.refresh, process.env.JWT_REFRESH_SECRET, {
      algorithms: ['HS256'],
      audience: 'refresh',
    });
  } catch {
    fail(401, 'Your session has expired. Please log in.');
  }
  const user = await User.findById(token.sub);
  if (!user) fail(401, 'Account unavailable.');
  await issue(res, user, user.role === 'admin' ? token.mode : 'user', req.cookies.refresh);
});
router.post('/logout', async (req, res) => {
  if (req.cookies.refresh)
    await User.updateOne(
      { 'sessions.digest': digest(req.cookies.refresh) },
      { $pull: { sessions: { digest: digest(req.cookies.refresh) } } },
    );
  res.clearCookie('refresh', cookie());
  ok(res, null, 'Logged out.');
});
router.get('/me', authenticate, (req, res) => ok(res, req.user));
module.exports = router;

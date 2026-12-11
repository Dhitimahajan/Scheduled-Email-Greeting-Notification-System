const Joi = require('joi');
const jwt = require('jsonwebtoken');
const { User } = require('./models');
const { log } = require('./config');
const objectId = Joi.string().hex().length(24);
const email = Joi.string()
  .trim()
  .lowercase()
  .max(254)
  .email({ tlds: { allow: false } });
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function validate(schema, value) {
  const result = schema.validate(value, { abortEarly: true, errors: { wrap: { label: false } } });
  if (result.error) fail(400, result.error.details[0].message);
  return result.value;
}
function ok(res, data, message = 'OK', status = 200) {
  return res.status(status).json({ success: true, data, message });
}
async function authenticate(req, res, next) {
  let token;
  try {
    token = jwt.verify(
      (req.get('Authorization') || '').replace(/^Bearer /, ''),
      process.env.JWT_ACCESS_SECRET,
      { algorithms: ['HS256'], audience: 'workspace' },
    );
  } catch {
    fail(401, 'Please log in to continue.');
  }
  const user = await User.findById(token.sub).lean();
  if (!user) fail(401, 'Account unavailable.');
  req.user = {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role === 'admin' && token.mode === 'admin' ? 'admin' : 'user',
  };
  next();
}
function admin(req, res, next) {
  if (req.user.role !== 'admin') fail(403, 'Administrator access required.');
  next();
}
async function owned(Model, userId, id, extra = {}) {
  validate(objectId.required(), id);
  const doc = await Model.findOne({ _id: id, userId, ...extra });
  if (!doc) fail(404, 'Record unavailable in this workspace.');
  return doc;
}
const paging = {
  page: Joi.number().integer().min(1).max(100000).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
};
function literalSearch(text) {
  return { $regex: text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
}
async function paginate(Model, where, { page, limit }, fields = '', sort = { _id: -1 }) {
  const [items, total] = await Promise.all([
    Model.find(where)
      .select(fields)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Model.countDocuments(where),
  ]);
  return { items, total, page, limit };
}
function errors(err, req, res, next) {
  if (res.headersSent) return next(err);
  let status = err.status || 500;
  let message = err.message;
  if (err.code === 11000) {
    status = 409;
    message = 'This record already exists.';
  }
  if (err.name === 'MulterError') {
    status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    message = 'Upload one file of up to 5 MB in the file field.';
  }
  if (status >= 500) {
    log.error('Request failed', { method: req.method, errorType: err.name });
    message = 'The request could not be completed.';
  }
  res.status(status).json({ success: false, data: null, message });
}
module.exports = {
  Joi,
  objectId,
  email,
  fail,
  validate,
  ok,
  authenticate,
  admin,
  owned,
  paging,
  literalSearch,
  paginate,
  errors,
};

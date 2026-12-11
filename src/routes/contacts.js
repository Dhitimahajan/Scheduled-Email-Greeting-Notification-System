const router = require('express').Router();
const multer = require('multer');
const path = require('path');
const { Contact } = require('../models');
const { Joi, email, paging, validate, literalSearch, owned, paginate, ok, fail } = require('../http');
const { importContacts, isoDate } = require('../services/importContacts');
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, parts: 2 },
});
router.post('/upload', upload.single('file'), async (req, res) => {
  if (!req.file || req.file.size < 2) fail(400, 'Choose a non-empty spreadsheet.');
  ok(
    res,
    await importContacts(
      req.user.id,
      req.file.buffer,
      path.extname(req.file.originalname).slice(1).toLowerCase(),
    ),
    'Contacts processed.',
  );
});
router.get('/', async (req, res) => {
  const q = validate(
    Joi.object({
      ...paging,
      search: Joi.string().trim().max(100),
      group: Joi.string().max(100),
      status: Joi.string().valid('active', 'unsubscribed'),
    }),
    req.query,
  );
  const where = { userId: req.user.id };
  if (q.search) where.$or = ['name', 'email'].map((key) => ({ [key]: literalSearch(q.search) }));
  if (q.group) where.group = q.group;
  if (q.status) where.unsubscribed = q.status === 'unsubscribed';
  ok(res, await paginate(Contact, where, q));
});
router.patch('/:id', async (req, res) => {
  const body = validate(
    Joi.object({
      name: Joi.string().trim().max(100),
      email,
      group: Joi.string().trim().max(100).allow(''),
      birthday: isoDate,
      unsubscribed: Joi.boolean().valid(true),
    }).min(1),
    req.body,
  );
  const contact = await owned(Contact, req.user.id, req.params.id);
  Object.assign(contact, body);
  await contact.save();
  ok(res, contact);
});
router.delete('/:id', async (req, res) => {
  const contact = await owned(Contact, req.user.id, req.params.id);
  await contact.deleteOne();
  ok(res, null, 'Contact removed.');
});
module.exports = router;

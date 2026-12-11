const router = require('express').Router();
const { Template, Schedule, Contact, transaction } = require('../models');
const { Joi, validate, owned, objectId, ok, fail } = require('../http');
const { cleanHtml, render } = require('../services/messages');
const { settings } = require('../config');
function input(body) {
  const data = validate(
    Joi.object({
      name: Joi.string().trim().max(100).required(),
      subject: Joi.string()
        .trim()
        .pattern(/^[^\r\n]+$/)
        .max(250)
        .required(),
      body: Joi.string().max(30000).required(),
      type: Joi.string().valid('greeting', 'custom').default('custom'),
      contentFormat: Joi.string().valid('text', 'html').default('text'),
    }),
    body,
  );
  if (data.contentFormat === 'html') {
    data.body = cleanHtml(data.body);
    if (!data.body.trim()) fail(400, 'Enter a message with supported HTML.');
  }
  return data;
}
router.get('/', async (req, res) =>
  ok(res, await Template.find({ userId: req.user.id }).sort({ createdAt: 1 })),
);
router.post('/', async (req, res) =>
  ok(res, await Template.create({ ...input(req.body), userId: req.user.id }), 'Template created.', 201),
);
router.put('/:id', async (req, res) => {
  const doc = await owned(Template, req.user.id, req.params.id);
  Object.assign(doc, input(req.body));
  await doc.save();
  ok(res, doc);
});
router.delete('/:id', async (req, res) => {
  const template = await owned(Template, req.user.id, req.params.id);
  await transaction(async (session) => {
    if (await Schedule.exists({ templateId: template._id }).session(session))
      fail(409, 'Choose a different template for linked schedules or birthday settings first.');
    await Template.deleteOne({ _id: template._id }, { session });
  });
  ok(res, null, 'Template deleted.');
});
router.post('/:id/preview', async (req, res) => {
  const body = validate(Joi.object({ contactId: objectId }), req.body || {});
  const template = await owned(Template, req.user.id, req.params.id);
  const contact = body.contactId
    ? await owned(Contact, req.user.id, body.contactId)
    : { name: 'Alex', email: 'alex@example.com', group: 'Sample' };
  ok(res, render(template, contact, settings().zone));
});
module.exports = router;

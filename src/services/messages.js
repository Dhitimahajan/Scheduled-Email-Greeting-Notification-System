const sanitize = require('sanitize-html');
const jwt = require('jsonwebtoken');
const { DateTime } = require('luxon');
const { settings } = require('../config');
const defaults = [
  [
    'Good Morning',
    'Good morning, {{name}}!',
    'Hi {{name}},\n\nWishing you a productive day ahead. Today is {{date}}.',
  ],
  [
    'Happy Friday',
    'Happy Friday, {{name}}!',
    'Hi {{name}},\n\nEnjoy the close of the week and the weekend ahead.',
  ],
  [
    'Have a Great Week',
    'Have a great week, {{name}}!',
    'Hi {{name}},\n\nHere is to a fresh start this week.',
  ],
  [
    'Birthday Wishes',
    'Happy Birthday, {{name}}!',
    'Hi {{name}},\n\nWishing you a wonderful birthday filled with happiness, success and memorable moments.\n\nHave an amazing year ahead!\n\nBest wishes,\nThe Team',
  ],
];
const cleanHtml = (html) =>
  sanitize(html, {
    allowedTags: ['p', 'br', 'b', 'strong', 'i', 'em', 'ul', 'ol', 'li', 'h2', 'blockquote'],
    allowedAttributes: {},
  });
const escape = (str) =>
  String(str).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
function render(template, contact, zone, at = new Date()) {
  const values = {
    name: contact.name || 'there',
    email: contact.email,
    group: contact.group,
    date: DateTime.fromJSDate(at, { zone }).setLocale('en').toFormat('d LLLL yyyy'),
  };
  function fill(input, html) {
    return input.replace(/{{\s*([^{}]*?)\s*}}/g, (_, key) => {
      const value = Object.hasOwn(values, key) ? values[key] || '' : '';
      return html ? escape(value) : value;
    });
  }
  const html = template.contentFormat === 'html';
  return {
    subject: fill(template.subject, false).replace(/[\r\n]+/g, ' '),
    body: html ? fill(cleanHtml(template.body), true) : fill(template.body, false),
    contentFormat: template.contentFormat,
  };
}
function outgoing(template, contact, zone, at) {
  const result = render(template, contact, zone, at);
  const token = jwt.sign({}, process.env.UNSUBSCRIBE_SECRET, {
    subject: String(contact._id),
    audience: 'unsubscribe',
    algorithm: 'HS256',
  });
  const link = settings().base + '/unsubscribe/' + token;
  const body =
    result.contentFormat === 'html'
      ? { html: result.body + '<p><a href="' + escape(link) + '">Unsubscribe from these emails</a></p>' }
      : { text: result.body + '\n\nUnsubscribe from these emails: ' + link };
  return {
    ...body,
    to: contact.email,
    subject: result.subject,
    from: process.env.SMTP_FROM || 'Greetings <greetings@example.com>',
  };
}
module.exports = { defaults, cleanHtml, render, outgoing };

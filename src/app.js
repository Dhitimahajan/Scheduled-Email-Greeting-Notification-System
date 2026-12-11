const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const path = require('path');
const mongoose = require('mongoose');
const { authenticate, ok, fail, errors } = require('./http');
const reports = require('./routes/reports');
const app = express();
app.disable('x-powered-by');
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        'upgrade-insecure-requests': process.env.NODE_ENV === 'production' ? [] : null,
        'script-src': ["'self'"],
        'style-src': ["'self'"],
        'font-src': ["'self'"],
        'frame-src': ["'self'"],
      },
    },
  }),
);
app.use(express.json({ limit: '96kb' }), cookieParser());
app.use((req, res, next) => {
  req.body ??= {};
  next();
});
app.use(express.static(path.join(__dirname, '../public'), { extensions: false }));
app.get('/health', (req, res) =>
  ok(
    res,
    {
      database: mongoose.connection.readyState === 1 ? 'connected' : 'unavailable',
      smtpConfigured: Boolean(process.env.SMTP_USER && process.env.SMTP_PASS),
    },
    'Service health',
    mongoose.connection.readyState === 1 ? 200 : 503,
  ),
);
app.get('/unsubscribe/:token', reports.unsubscribe);
app.use('/auth', require('./routes/auth'));
app.use(authenticate);
app.get('/samples/contacts.xlsx', (req, res) =>
  res.download(path.join(__dirname, '../samples/contacts.xlsx')),
);
app.use('/contacts', require('./routes/contacts'));
app.use('/templates', require('./routes/templates'));
app.use('/schedules', require('./routes/schedules').router);
app.use(reports.router);
app.use((req, res) => fail(404, 'Endpoint unavailable.'));
app.use(errors);
module.exports = app;

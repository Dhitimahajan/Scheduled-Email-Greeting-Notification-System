// Hosted diagnostic: verify STARTTLS and authentication without creating jobs or sending mail.
const { transport } = require('../src/jobs/emailWorker');

async function main() {
  if (process.env.JOBS_ENABLED !== 'false') throw new Error('Set JOBS_ENABLED=false before checking SMTP.');
  if (process.env.SMTP_HOST !== 'sandbox.smtp.mailtrap.io' ||
      process.env.SMTP_PORT !== '2525' || process.env.SMTP_SECURE !== 'false') {
    throw new Error('Use Mailtrap Sandbox on port 2525 with STARTTLS.');
  }
  const smtp = transport();
  if (!smtp) throw new Error('Set the sandbox username and password in the service environment.');
  try {
    await smtp.verify();
    console.log('Hosted sandbox SMTP connection, STARTTLS and authentication passed. No message sent.');
  } catch (err) {
    const code = /^[A-Z0-9_]+$/.test(err.code || '') ? err.code : 'SMTP_ERROR';
    throw new Error('Sandbox SMTP verification failed (' + code + ').');
  } finally {
    smtp.close();
  }
}

main().catch(err => {
  console.error(err.message);
  process.exitCode = 1;
});

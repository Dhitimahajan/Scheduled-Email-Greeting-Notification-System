require('dotenv').config({ quiet: true });
const fs = require('fs'),
  path = require('path'),
  mongoose = require('mongoose');
const { connect, User } = require('../src/models');
async function main() {
  const email = (process.argv[2] || '').trim().toLowerCase();
  if (!email) throw new Error('Use npm run make-admin -- registered@example.com');
  const uri = process.argv.includes('--local')
    ? fs.readFileSync(path.join(__dirname, '../.local/uri.txt'), 'utf8')
    : process.env.MONGODB_URI;
  await connect(uri);
  const result = await User.updateOne({ email }, { $set: { role: 'admin' } });
  if (!result.matchedCount) throw new Error('Register this account first.');
  console.log('Account can now log in with the Admin role.');
}
main()
  .catch((err) => {
    console.error(err.name === 'Error' ? err.message : err.name);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());

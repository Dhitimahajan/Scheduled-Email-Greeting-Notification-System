const XLSX = require('xlsx');
const { DateTime } = require('luxon');
const { Contact } = require('../models');
const { Joi, email, fail } = require('../http');
const isoDate = Joi.string()
  .pattern(/^\d{4}-\d{2}-\d{2}$/)
  .custom((value, helpers) =>
    DateTime.fromISO(value, { zone: 'utc' }).isValid ? value : helpers.error('any.invalid'),
  )
  .allow('');
const contactSchema = Joi.object({
  email: email.required(),
  name: Joi.string().trim().max(100).empty('').default('there'),
  group: Joi.string().trim().allow('').max(100).default(''),
  birthday: isoDate.default(''),
});
function birthdayValue(value, date1904) {
  if (typeof value !== 'number') return String(value ?? '').trim();
  const parts = XLSX.SSF.parse_date_code(value, { date1904 });
  if (!parts) return 'invalid';
  return [parts.y, parts.m, parts.d].map((n, i) => String(n).padStart(i ? 2 : 4, '0')).join('-');
}
function parseContacts(buffer, ext) {
  if (!['csv', 'xlsx'].includes(ext)) fail(400, 'Choose a CSV or XLSX file.');
  if (ext === 'xlsx' && (buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50))
    fail(400, 'Invalid XLSX file.');
  let book;
  try {
    const input = ext === 'csv' ? new TextDecoder('utf-8', { fatal: true }).decode(buffer) : buffer;
    if (ext === 'csv' && /\x00/.test(input)) throw new Error();
    book = XLSX.read(input, {
      type: ext === 'csv' ? 'string' : 'buffer',
      raw: true,
      sheets: 0,
      sheetRows: 5002,
    });
  } catch {
    fail(400, 'Could not read the spreadsheet. Use XLSX or UTF-8 CSV.');
  }
  const sheet = book.Sheets[book.SheetNames[0]];
  if (!sheet || !sheet['!ref']) fail(400, 'The file is empty.');
  const range = XLSX.utils.decode_range(sheet['!fullref'] || sheet['!ref']);
  if (range.e.r > 5000) fail(400, 'A file may contain up to 5,000 data rows.');
  const columns = new Map();
  for (let col = 0; col <= range.e.c; col++) {
    const key = String(sheet[XLSX.utils.encode_cell({ r: 0, c: col })]?.v || '')
      .trim()
      .toLowerCase();
    if (!['name', 'email', 'birthday', 'group'].includes(key)) continue;
    if (columns.has(key)) fail(400, 'Repeated column: ' + key);
    columns.set(key, col);
  }
  if (!columns.has('email')) fail(400, 'Include an email column in the first row.');
  const rows = [],
    errors = [],
    seen = new Set();
  let duplicates = 0,
    total = 0;
  for (let r = 1; r <= range.e.r; r++) {
    const row = {};
    for (const [key, c] of columns) {
      const value = sheet[XLSX.utils.encode_cell({ r, c })]?.v;
      row[key] =
        key === 'birthday'
          ? birthdayValue(value, !!book.Workbook?.WBProps?.date1904)
          : String(value ?? '').trim();
    }
    if (!Object.values(row).some(Boolean)) continue;
    total++;
    const { value, error } = contactSchema.validate(row);
    if (error) {
      errors.push({ row: r + 1, email: row.email, reason: 'Invalid ' + error.details[0].path[0] });
      continue;
    }
    if (seen.has(value.email)) {
      duplicates++;
      continue;
    }
    seen.add(value.email);
    rows.push(value);
  }
  return { rows, total, duplicates, invalid: errors.length, errors };
}
async function importContacts(userId, buffer, ext) {
  const { rows, ...summary } = parseContacts(buffer, ext);
  let inserted = 0;
  for (let start = 0; start < rows.length; start += 500) {
    const batch = rows.slice(start, start + 500);
    const writes = batch.map((row) => ({
      updateOne: {
        filter: { userId, email: row.email },
        update: { $setOnInsert: { ...row, userId, createdAt: new Date(), updatedAt: new Date() } },
        upsert: true,
        timestamps: false,
      },
    }));
    try {
      inserted += (await Contact.bulkWrite(writes, { ordered: false })).upsertedCount;
    } catch (err) {
      if (!err.writeErrors?.length || err.writeErrors.some((item) => item.code !== 11000)) throw err;
      inserted += err.result.upsertedCount;
    }
  }
  return { ...summary, duplicates: summary.duplicates + rows.length - inserted, inserted };
}
module.exports = { parseContacts, importContacts, isoDate };

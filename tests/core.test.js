const XLSX = require('xlsx');
const { parseContacts } = require('../src/services/importContacts');
const { render } = require('../src/services/messages');
const { occurrence, localDay } = require('../src/services/timing');
const { delays } = require('../src/jobs/emailWorker');
function workbook(rows) {
  const b = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet(rows), 'Contacts');
  return XLSX.write(b, { type: 'buffer', bookType: 'xlsx' });
}
const csv = (text) => parseContacts(Buffer.from(text), 'csv');
test('XLSX headers, blank names and Excel date serials normalize', () => {
  const result = parseContacts(
    workbook([
      [' Email ', 'name', 'Birthday'],
      [' Anu@Example.com ', '', 45292],
    ]),
    'xlsx',
  );
  expect(result.rows[0]).toMatchObject({
    email: 'anu@example.com',
    name: 'there',
    birthday: '2024-01-01',
  });
});
test('invalid calendar dates and emails preserve spreadsheet row numbers', () => {
  const result = csv('email,birthday\na@example.com,2025-02-29\n,\nbad,');
  expect(result.errors.map((e) => e.row)).toEqual([2, 4]);
  expect(result.invalid).toBe(2);
});
test('CSV import suppresses case-insensitive duplicates and skips blank rows', () => {
  const result = csv('email,name\na@example.com,A\n,\nA@example.com,B');
  expect(result.duplicates).toBe(1);
  expect(result.total).toBe(2);
});
test('requires an email header', () =>
  expect(() => csv('name,group\nAlex,Design')).toThrow(/email column/));
test('rejects more than 5000 data rows', () =>
  expect(() => csv('email\n' + 'a@example.com\n'.repeat(5001))).toThrow(/5,000/));
test('rejects a renamed text file supplied as XLSX', () =>
  expect(() => parseContacts(Buffer.from('not a workbook'), 'xlsx')).toThrow(/XLSX/));
test('personalization handles fallback names, local dates and unknown keys', () => {
  const rendered = render(
    { subject: 'Hi {{name}}', body: '{{date}} {{group}} {{unknown}} {{email}}', contentFormat: 'text' },
    { group: 'Studio', email: 'a@example.com' },
    'Asia/Kolkata',
    new Date('2026-12-10T20:00Z'),
  );
  expect(rendered).toMatchObject({
    subject: 'Hi there',
    body: '11 December 2026 Studio  a@example.com',
  });
});
test('HTML strips unapproved tags and escapes recipient markup', () => {
  const v = render(
    { subject: 'Hi', body: '<script>bad()</script><b>{{name}}</b>', contentFormat: 'html' },
    { name: '<i>A</i>' },
    'UTC',
  );
  expect(v.body).toBe('<b>&lt;i&gt;A&lt;/i&gt;</b>');
});
const daily = { type: 'daily', time: '09:00', timezone: 'Asia/Kolkata' };
test('daily local time is converted to UTC', () =>
  expect(occurrence(daily, new Date('2026-12-10T00:00Z')).toISOString()).toBe(
    '2026-12-10T03:30:00.000Z',
  ));
test('passed daily time crosses a year boundary', () =>
  expect(occurrence(daily, new Date('2026-12-31T15:00Z')).toISOString()).toBe(
    '2027-01-01T03:30:00.000Z',
  ));
test('weekly schedule chooses the next of multiple weekdays', () =>
  expect(
    occurrence(
      { ...daily, type: 'weekly', daysOfWeek: [1, 5] },
      new Date('2026-12-11T05:00Z'),
    ).toISOString(),
  ).toBe('2026-12-14T03:30:00.000Z'));
test('one-time schedule accepts a future local time', () =>
  expect(
    occurrence(
      { ...daily, type: 'one-time', sendAt: '2027-01-01T00:05' },
      new Date('2026-12-10T00:00Z'),
    ).toISOString(),
  ).toBe('2026-12-31T18:35:00.000Z'));
test('one-time schedule rejects a past date', () =>
  expect(() =>
    occurrence({ ...daily, type: 'one-time', sendAt: '2025-01-01T00:05' }, new Date('2026-01-01')),
  ).toThrow(/future/));
test('invalid timezone is rejected', () =>
  expect(() => occurrence({ ...daily, timezone: 'Imaginary/Place' })).toThrow(/timezone/));
test('spring-forward gap skips a missing recurring time', () =>
  expect(
    occurrence(
      { type: 'daily', time: '02:30', timezone: 'America/New_York' },
      new Date('2026-03-08T05:00Z'),
    ).toISOString(),
  ).toBe('2026-03-09T06:30:00.000Z'));
test('fall-back ambiguity uses first occurrence', () =>
  expect(
    occurrence(
      { type: 'daily', time: '01:30', timezone: 'America/New_York' },
      new Date('2026-11-01T04:00Z'),
    ).toISOString(),
  ).toBe('2026-11-01T05:30:00.000Z'));
test('birthday day is determined in the schedule timezone', () =>
  expect(localDay(new Date('2026-12-10T22:00Z'), 'Asia/Kolkata')).toBe('2026-12-11'));
test('retry delays follow one, five and fifteen minutes', () => expect(delays).toEqual([1, 5, 15]));

const XLSX = require('xlsx');
const { DateTime } = require('luxon');
const path = require('path');
const today = DateTime.now().setZone('Asia/Kolkata').toFormat('MM-dd');
const rows = [['name', 'email', 'birthday', 'group']];
const names = ['Ari', 'Mira', 'Sam', 'Devi', 'Robin', 'Noor'];
for (let i = 1; i <= 320; i++) {
  const id = i % 40 === 0 ? i - 1 : i;
  const email = i % 37 === 0 ? 'missing-domain' : 'contact' + id + '@example.com';
  const birthday = i % 51 === 0 ? '2001-02-30' : i <= 3 ? '2000-' + today : i % 3 ? '' : '2000-06-16';
  rows.push([
    i % 9 ? names[i % names.length] + ' ' + i : '',
    email,
    birthday,
    ['Sales', 'Studio', 'Support', ''][i % 4],
  ]);
}
const book = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Contacts');
XLSX.writeFile(book, path.join(__dirname, '../samples/contacts.xlsx'));
console.log('Generated 320 sample rows in samples/contacts.xlsx.');

import { api, downloadSample } from './api.js';
import {
  $,
  view,
  icon,
  esc,
  note,
  action,
  actions,
  table,
  pager,
  modal,
  submit,
  values,
  query,
  badge,
} from './ui.js';
export async function load() {
  view().innerHTML =
    '<div class="panel upload"><form class="drop" id="upload"><label><i>' +
    icon('upload') +
    '</i><strong>Upload your Excel or CSV file</strong><small>Maximum 5 MB · Up to 5,000 rows</small><input required type="file" name="file" accept=".csv,.xlsx"></label><button class="primary" type="submit">Upload file</button></form><aside id="sample"><h3>Sample spreadsheet</h3><p class="small">Use the columns name, email, birthday and group.</p></aside></div><div id="result"></div><form class="toolbar" id="filters"><label>Search contacts<input name="search" placeholder="Name or email"></label><label>Group<input name="group" placeholder="All groups"></label><label>Status<select name="status"><option value="">All statuses</option><option value="active">Active</option><option value="unsubscribed">Unsubscribed</option></select></label><button class="secondary" type="submit">Apply filters</button></form><div id="list"></div>';
  $('#sample').append(action('Download sample ↓', downloadSample, 'primary'));
  const upload = $('#upload'),
    file = upload.elements.file;
  upload.ondragover = (e) => {
    e.preventDefault();
    upload.classList.add('drag');
  };
  upload.ondragleave = () => upload.classList.remove('drag');
  upload.ondrop = (e) => {
    e.preventDefault();
    upload.classList.remove('drag');
    file.files = e.dataTransfer.files;
  };
  submit(upload, async (body) => {
    if (file.files[0].size > 5 * 1024 * 1024) throw new Error('Choose a file of 5 MB or less.');
    note('Processing spreadsheet…');
    const data = await api('/contacts/upload', { method: 'POST', body });
    note(
      'Processed ' +
        data.total +
        ' rows · ' +
        data.inserted +
        ' inserted · ' +
        data.duplicates +
        ' duplicates · ' +
        data.invalid +
        ' invalid.',
    );
    const result = $('#result');
    result.replaceChildren();
    if (data.errors.length) {
      const details = document.createElement('details');
      details.innerHTML = '<summary>View row errors (' + data.invalid + ')</summary>';
      details.append(
        table(
          ['Row', 'Email', 'Reason'],
          data.errors.map((e) => [e.row, e.email, e.reason]),
        ),
      );
      result.append(details);
    }
    upload.reset();
    await list();
  });
  let filters = {},
    current = 1;
  submit($('#filters'), async (f) => {
    filters = values(f);
    await list(1);
  });
  async function list(page = 1) {
    const result = await api('/contacts?' + query({ ...filters, page }));
    if (!result.items.length && page > 1) return list(page - 1);
    current = page;
    const rows = result.items.map((c) => [
      c.name,
      c.email,
      c.birthday || '—',
      c.group || '—',
      badge(c.unsubscribed ? 'unsubscribed' : 'active', c.unsubscribed ? 'Unsubscribed' : 'Active'),
      actions(
        action('Edit', () => edit(c)),
        action('Delete', async () => {
          if (confirm('Delete ' + c.email + '?')) {
            await api('/contacts/' + c._id, { method: 'DELETE' });
            await list(current);
          }
        }),
        ...(!c.unsubscribed
          ? [
              action('Unsubscribe', async () => {
                if (confirm('Unsubscribe ' + c.email + ' from future deliveries?')) {
                  await api('/contacts/' + c._id, { method: 'PATCH', body: { unsubscribed: true } });
                  await list(current);
                }
              }),
            ]
          : []),
      ),
    ]);
    $('#list').replaceChildren(
      table(
        ['Name', 'Email', 'Birthday', 'Group', 'Status', 'Actions'],
        rows,
        'No contacts found. Upload a spreadsheet or adjust your filters.',
      ),
      pager(result, list),
    );
  }
  function edit(c) {
    const d = modal(
      'Edit contact',
      '<form>' +
        [
          ['name', 'Name', 'text'],
          ['email', 'Email', 'email'],
          ['group', 'Group', 'text'],
          ['birthday', 'Birthday', 'date'],
        ]
          .map(
            ([k, label, type]) =>
              '<label>' +
              label +
              '<input name="' +
              k +
              '" type="' +
              type +
              '" value="' +
              esc(c[k]) +
              '" ' +
              (['email', 'name'].includes(k) ? 'required' : '') +
              '></label>',
          )
          .join('') +
        '<button type="submit" class="primary">Save changes</button></form>',
    );
    submit($('form', d), async (f) => {
      await api('/contacts/' + c._id, { method: 'PATCH', body: values(f) });
      d.close();
      note('Contact updated.');
      await list(current);
    });
  }
  await list();
}

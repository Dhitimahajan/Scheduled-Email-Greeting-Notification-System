import { api } from './api.js';
import {
  $,
  view,
  esc,
  note,
  action,
  actions,
  table,
  modal,
  submit,
  values,
  option,
  allContacts,
  stamp,
} from './ui.js';
export async function load() {
  $('#head-action').replaceChildren(action('+ Create template', () => edit(), 'primary'));
  view().innerHTML =
    '<label class="toolbar">Search templates<input id="search" type="search" placeholder="Name or subject"></label><div id="list"></div>';
  let records = [];
  async function refresh() {
    records = await api('/templates');
    list();
  }
  function list() {
    const search = $('#search').value.trim().toLowerCase();
    const rows = records
      .filter((t) => (t.name + ' ' + t.subject).toLowerCase().includes(search))
      .map((t) => [
        t.name,
        t.subject,
        t.type,
        stamp(t.updatedAt),
        actions(
          action('Edit', () => edit(t)),
          action('Preview', () => preview(t)),
          action('Delete', async () => {
            if (confirm('Delete template “' + t.name + '”?')) {
              await api('/templates/' + t._id, { method: 'DELETE' });
              await refresh();
              note('Template deleted.');
            }
          }),
        ),
      ]);
    $('#list').replaceChildren(
      table(
        ['Template name', 'Subject', 'Type', 'Last updated', 'Actions'],
        rows,
        'No matching templates.',
      ),
    );
  }
  function edit(t = {}) {
    const d = modal(
      t._id ? 'Edit template' : 'Create template',
      '<form><label>Template name<input name="name" maxlength="100" required value="' +
        esc(t.name) +
        '"></label><div class="form-grid"><label>Type<select name="type">' +
        option('custom', 'Custom', t.type) +
        option('greeting', 'Greeting', t.type) +
        '</select></label><label>Format<select name="contentFormat">' +
        option('text', 'Plain text', t.contentFormat) +
        option('html', 'HTML', t.contentFormat) +
        '</select></label></div><label>Subject<input name="subject" maxlength="250" required value="' +
        esc(t.subject) +
        '"></label><label>Message body<textarea name="body" maxlength="30000" required>' +
        esc(t.body) +
        '</textarea></label><p class="small">Use {{name}}, {{email}}, {{date}} and {{group}} to insert each recipient’s details when the message is sent.</p><div class="actions"><button type="button" class="secondary" data-cancel>Cancel</button><button type="submit" class="primary">Save template</button></div></form>',
    );
    $('[data-cancel]', d).onclick = () => d.close();
    submit($('form', d), async (f) => {
      await api('/templates' + (t._id ? '/' + t._id : ''), {
        method: t._id ? 'PUT' : 'POST',
        body: values(f),
      });
      d.close();
      await refresh();
      note('Template saved.');
    });
  }
  async function preview(t) {
    const contacts = await allContacts();
    const d = modal(
      'Template preview',
      '<form><label>Preview recipient<select name="contactId"><option value="">Sample contact</option>' +
        contacts.map((c) => option(c._id, c.name + ' · ' + c.email)).join('') +
        '</select></label><button type="submit" class="secondary">Update preview</button></form><section class="panel section"><strong id="subject"></strong><div id="body" class="section"></div><small>Unsubscribe from these emails · Personalized link added on send</small></section>',
    );
    async function render(contactId) {
      const result = await api('/templates/' + t._id + '/preview', {
        method: 'POST',
        body: contactId ? { contactId } : {},
      });
      $('#subject', d).textContent = result.subject;
      const el = $('#body', d);
      el.replaceChildren();
      if (result.contentFormat === 'html') {
        const frame = document.createElement('iframe');
        frame.className = 'preview-frame';
        frame.title = 'Sanitized email preview';
        frame.setAttribute('sandbox', '');
        frame.srcdoc = result.body;
        el.append(frame);
      } else {
        el.className = 'section preview';
        el.textContent = result.body;
      }
    }
    submit($('form', d), (f) => render(f.get('contactId')));
    await render();
  }
  $('#search').oninput = list;
  await refresh();
}

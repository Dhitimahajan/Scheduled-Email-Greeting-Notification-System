import { api } from './api.js';
import { $, view, esc, options, submit, note, table, badge } from './ui.js';
export async function load() {
  const [s, templates, contacts] = await Promise.all([
    api('/birthdays/settings'),
    api('/templates'),
    api('/birthdays/today'),
  ]);
  view().innerHTML =
    '<form id="settings" class="panel"><div class="row"><h3>Enable birthday greetings</h3><label class="check"><input class="switch" type="checkbox" name="enabled" ' +
    (s.isActive ? 'checked' : '') +
    '>Enabled</label></div><p class="small" id="state"></p><label>Greeting template<select name="templateId" required>' +
    options(templates, s.templateId) +
    '</select></label><div class="form-grid"><label>Sending time<input type="time" name="time" required value="' +
    esc(s.time) +
    '"></label><label>Timezone<input name="timezone" required value="' +
    esc(s.timezone) +
    '"></label></div><div><button type="submit" class="primary">Save settings</button></div></form><h2 class="section">Today’s birthdays</h2><div id="list"></div>';
  const form = $('#settings');
  function state() {
    $('#state').textContent = form.elements.enabled.checked
      ? 'Subscribed contacts will receive greetings on their birthday.'
      : 'Automatic birthday greetings are disabled.';
  }
  form.elements.enabled.onchange = state;
  state();
  $('#list').append(
    table(
      ['Name', 'Email', 'Birthday', 'Greeting status'],
      contacts.map((c) => [c.name, c.email, c.birthday, badge(c.status, c.status)]),
      'No birthdays today.',
    ),
  );
  submit(form, async (f) => {
    await api('/birthdays/settings', {
      method: 'PATCH',
      body: {
        isActive: f.has('enabled'),
        templateId: f.get('templateId'),
        timezone: f.get('timezone'),
        time: f.get('time'),
      },
    });
    await load();
    note('Birthday settings saved.');
  });
}

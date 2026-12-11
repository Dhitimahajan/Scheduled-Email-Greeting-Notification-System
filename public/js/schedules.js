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
  option,
  options,
  allContacts,
  badge,
  stamp,
} from './ui.js';
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
function recipients(filter) {
  return filter.mode === 'all'
    ? 'All contacts'
    : filter.mode === 'group'
      ? filter.group
      : filter.contactIds.length + ' selected';
}
export async function load() {
  const templates = await api('/templates');
  $('#head-action').replaceChildren(action('+ Create schedule', () => edit(), 'primary'));
  async function refresh() {
    const records = await api('/schedules');
    const rows = records.map((s) => [
      templates.find((t) => t._id === s.templateId)?.name || 'Template',
      s.type + (s.type === 'weekly' ? ' · ' + s.daysOfWeek.map((n) => days[n - 1]).join(', ') : ''),
      recipients(s.recipientFilter),
      (s.type === 'one-time' ? s.sendAt : s.time) + ' · ' + s.timezone,
      stamp(s.nextRunAt, s.timezone),
      stamp(s.lastRunAt, s.timezone),
      badge(
        s.isActive ? 'active' : 'paused',
        s.isActive ? 'Active' : s.type === 'one-time' && s.lastRunAt ? 'Completed' : 'Paused',
      ),
      actions(
        action('Edit', () => edit(s)),
        action(s.isActive ? 'Pause' : 'Resume', async () => {
          await api('/schedules/' + s._id, { method: 'PATCH', body: { isActive: !s.isActive } });
          await refresh();
          note('Schedule updated.');
        }),
        action('Send now', async () => {
          if (!confirm('Queue a new run for ' + recipients(s.recipientFilter) + '?')) return;
          const cacheKey = 'send-' + s._id;
          const key = sessionStorage.getItem(cacheKey) || crypto.randomUUID();
          sessionStorage.setItem(cacheKey, key);
          await api('/schedules/' + s._id + '/send-now', {
            method: 'POST',
            headers: { 'Idempotency-Key': key },
          });
          sessionStorage.removeItem(cacheKey);
          note('Run requested. The scheduler will pick it up within a minute.');
        }),
        action('Statistics', async () => {
          const v = await api('/schedules/' + s._id + '/stats');
          modal(
            'Latest run',
            '<p>' +
              esc(stamp(v.runDate, s.timezone)) +
              '</p><dl>' +
              ['sent', 'failed', 'pending', 'skipped', 'total']
                .map((k) => '<dt>' + k + '</dt><dd>' + v[k] + '</dd>')
                .join('') +
              '</dl>',
          );
        }),
        action('Delete', async () => {
          if (confirm('Delete this schedule? Deliveries already queued will continue.')) {
            await api('/schedules/' + s._id, { method: 'DELETE' });
            await refresh();
            note('Schedule deleted.');
          }
        }),
      ),
    ]);
    view().replaceChildren(
      table(
        [
          'Template',
          'Frequency',
          'Recipients',
          'Local time',
          'Next run',
          'Last regular run',
          'Status',
          'Actions',
        ],
        rows,
        'No schedules yet. Create a schedule to plan your first delivery.',
      ),
    );
  }
  async function edit(s = {}) {
    const contacts = (await allContacts()).filter((c) => !c.unsubscribed);
    const filter = s.recipientFilter || { mode: 'all' };
    const groups = [...new Set([...contacts.map((c) => c.group), filter.group].filter(Boolean))].sort();
    const d = modal(
      s._id ? 'Edit schedule' : 'Create schedule',
      '<form><label>Template<select name="templateId" required>' +
        options(templates, s.templateId) +
        '</select></label><div class="form-grid"><label>Frequency<select name="type">' +
        ['daily', 'weekly', 'one-time'].map((type) => option(type, type, s.type)).join('') +
        '</select></label><label>Timezone<input name="timezone" required value="' +
        esc(s.timezone || 'Asia/Kolkata') +
        '"></label></div><label data-for="time">Sending time<input type="time" name="time" value="' +
        esc(s.time || '09:00') +
        '"></label><label data-for="once">Local date and time<input type="datetime-local" name="sendAt" value="' +
        esc(s.sendAt) +
        '"></label><fieldset data-for="days"><legend>Weekdays</legend><div class="checks">' +
        days
          .map(
            (day, i) =>
              '<label><input type="checkbox" name="days" value="' +
              (i + 1) +
              '" ' +
              (s.daysOfWeek?.includes(i + 1) ? 'checked' : '') +
              '>' +
              day +
              '</label>',
          )
          .join('') +
        '</div></fieldset><label>Recipients<select name="mode">' +
        [
          ['all', 'All contacts'],
          ['group', 'One group'],
          ['specific', 'Specific contacts'],
        ]
          .map(([k, l]) => option(k, l, filter.mode))
          .join('') +
        '</select></label><label data-for="group">Group<select name="group"><option value="">Choose a group</option>' +
        groups.map((g) => option(g, g, filter.group)).join('') +
        '</select></label><label data-for="specific">Contacts (Ctrl or Cmd to select several)<select multiple size="5" name="contactIds">' +
        contacts
          .map((c) =>
            option(c._id, c.name + ' · ' + c.email, filter.contactIds?.includes(c._id) ? c._id : ''),
          )
          .join('') +
        '</select></label><p class="small" id="summary"></p><button type="submit" class="primary">Save schedule</button></form>',
    );
    const form = $('form', d),
      fields = form.elements;
    function sync() {
      const type = fields.type.value,
        mode = fields.mode.value;
      for (const [name, visible] of Object.entries({
        time: type !== 'one-time',
        once: type === 'one-time',
        days: type === 'weekly',
        group: mode === 'group',
        specific: mode === 'specific',
      })) {
        const el = $('[data-for="' + name + '"]', d);
        el.hidden = !visible;
        el.querySelectorAll('input,select').forEach((input) => {
          input.disabled = !visible;
          input.required = visible && name !== 'days';
        });
      }
      const audience =
        mode === 'all'
          ? 'all subscribed contacts'
          : mode === 'group'
            ? fields.group.value || 'a group'
            : fields.contactIds.selectedOptions.length + ' selected contacts';
      $('#summary', d).textContent =
        (fields.templateId.selectedOptions[0]?.text || 'Template') +
        ' · ' +
        type +
        ' · ' +
        (type === 'one-time' ? fields.sendAt.value : fields.time.value) +
        ' ' +
        fields.timezone.value +
        ' · ' +
        audience;
    }
    form.addEventListener('input', sync);
    sync();
    submit(form, async (f) => {
      const type = f.get('type'),
        mode = f.get('mode');
      const body = {
        type,
        templateId: f.get('templateId'),
        timezone: f.get('timezone'),
        recipientFilter: { mode },
      };
      if (type === 'one-time') body.sendAt = f.get('sendAt');
      else body.time = f.get('time');
      if (type === 'weekly') {
        body.daysOfWeek = f.getAll('days').map(Number);
        if (!body.daysOfWeek.length) throw new Error('Select at least one weekday.');
      }
      if (mode === 'specific') body.recipientFilter.contactIds = f.getAll('contactIds');
      if (mode === 'group') body.recipientFilter.group = f.get('group');
      await api('/schedules' + (s._id ? '/' + s._id : ''), { method: s._id ? 'PATCH' : 'POST', body });
      d.close();
      await refresh();
      note('Schedule saved.');
    });
  }
  await refresh();
}

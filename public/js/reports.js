import { api } from './api.js';
import {
  $,
  view,
  esc,
  option,
  submit,
  values,
  query,
  table,
  badge,
  pager,
  metrics,
  stamp,
  action,
  modal,
} from './ui.js';
export async function load(page) {
  const system = page === 'admin-logs',
    users = page === 'admin-users';
  let filters = {};
  const schedules = users || system ? [] : await api('/schedules');
  const templates = schedules.length ? await api('/templates') : [];
  view().innerHTML =
    '<div id="metrics"></div><form class="toolbar"><label>Search<input name="search" placeholder="' +
    (users ? 'Name or email' : 'Recipient or subject') +
    '"></label>' +
    (users
      ? ''
      : '<label>Status<select name="status"><option value="">All statuses</option>' +
        ['sent', 'queued', 'failed', 'skipped']
          .map((s) => option(s, s === 'queued' ? 'Pending' : s))
          .join('') +
        '</select></label><label>Run date<input type="date" name="date"></label>' +
        (system
          ? '<label>Owner ID<input name="userId" placeholder="All users" pattern="[0-9a-fA-F]{24}"></label>'
          : '<label>Schedule<select name="schedule"><option value="">All schedules</option>' +
            schedules
              .map((s) =>
                option(
                  s._id,
                  (templates.find((t) => t._id === s.templateId)?.name || s._id) + ' · ' + s.type,
                ),
              )
              .join('') +
            '</select></label>')) +
    '<button type="submit" class="secondary">Apply filters</button></form><div id="list"></div>';
  submit($('form', view()), async (f) => {
    filters = values(f);
    await list(1);
  });
  async function list(n = 1) {
    const result = await api(
      (users ? '/admin/users' : system ? '/admin/logs' : '/logs') + '?' + query({ ...filters, page: n }),
    );
    if (users) {
      $('#list').replaceChildren(
        table(
          ['Name', 'Email', 'Role', 'Joined', 'User ID'],
          result.items.map((u) => [u.name, u.email, badge(u.role), stamp(u.createdAt), u._id]),
          'No matching accounts.',
        ),
        pager(result, list),
      );
      return;
    }
    const c = result.counts;
    $('#metrics').innerHTML = metrics([
      ['logs', 'All', c.all],
      ['send', 'Sent', c.sent],
      ['clock', 'Pending', c.queued],
      ['alert', 'Failed', c.failed],
    ]);
    const rows = result.items.map((l) => [
      ...(system ? [l.ownerEmail] : []),
      l.email,
      l.templateName,
      l.subject,
      stamp(l.runDate),
      badge(l.status, l.status === 'queued' ? 'Pending' : l.status),
      l.attempts,
      stamp(l.sentAt),
      l.error || '—',
      action('Details', () => {
        const d = modal(
          'Delivery details',
          '<p><strong>' +
            esc(l.email) +
            '</strong><br>' +
            esc(l.subject) +
            '</p><h3 class="section">Attempt history</h3><div class="history"></div>',
        );
        $('.history', d).append(
          table(
            ['Time', 'Result', 'Error'],
            l.attemptHistory.map((a) => [stamp(a.at), a.status, a.error || '—']),
            'No SMTP attempts yet.',
          ),
        );
      }),
    ]);
    $('#list').replaceChildren(
      table(
        [
          ...(system ? ['Owner'] : []),
          'Recipient',
          'Schedule/template',
          'Subject',
          'Run date',
          'Status',
          'Attempts',
          'Sent at',
          'Error',
          'Details',
        ],
        rows,
        'No deliveries match these filters.',
      ),
      pager(result, list),
    );
  }
  await list();
}

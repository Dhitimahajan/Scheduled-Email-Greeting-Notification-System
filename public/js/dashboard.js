import { api } from './api.js';
import { view, esc, icon, metrics, stamp } from './ui.js';
export async function load(page) {
  const system = page === 'admin';
  const [data, prefs] = await Promise.all([
    api(system ? '/admin/summary' : '/dashboard'),
    system ? null : api('/birthdays/settings'),
  ]);
  const entries = system
    ? [
        ['contacts', 'Registered users', data.users],
        ['send', 'System emails sent', data.sent],
        ['alert', 'Failed deliveries', data.failed],
        ['schedules', 'Active schedules', data.active],
      ]
    : [
        ['contacts', 'My contacts', data.contacts],
        ['schedules', 'Active schedules', data.active],
        ['send', 'Emails sent today', data.sent],
        ['alert', 'Failed today', data.failed],
      ];
  view().innerHTML =
    metrics(entries) +
    '<h2 class="section">Upcoming schedules</h2>' +
    (data.upcoming.length
      ? '<ul class="list">' +
        data.upcoming
          .map(
            (s) =>
              '<li><i>' +
              icon('schedules') +
              '</i><div><strong>' +
              esc(s.templateId?.name || 'Template') +
              '</strong><small>' +
              esc(s.type) +
              ' · ' +
              esc(stamp(s.nextRunAt, s.timezone)) +
              ' · ' +
              esc(s.timezone) +
              ' · ' +
              esc(
                s.recipientFilter.mode === 'group' ? s.recipientFilter.group : s.recipientFilter.mode,
              ) +
              ' · Active</small></div></li>',
          )
          .join('') +
        '</ul>'
      : '<p class="empty">No schedules yet.' +
        (system
          ? ''
          : ' <a href="/contacts.html">Upload your contacts</a> and <a href="/schedules.html">create your first schedule</a>.') +
        '</p>') +
    '<div class="panel section row"><div><h3>Pending deliveries</h3><p>' +
    data.pending +
    ' queued</p></div><a href="/' +
    (system ? 'admin-logs' : 'logs') +
    '.html">View delivery logs →</a></div>' +
    (system
      ? '<a href="/admin-users.html">View registered users →</a>'
      : '<div class="panel row"><div><h3>Today’s birthdays</h3><p>' +
        data.birthdays +
        ' eligible · Automation ' +
        (prefs.isActive ? 'enabled' : 'disabled') +
        '</p></div><a href="/birthdays.html">Birthday settings →</a></div>');
}

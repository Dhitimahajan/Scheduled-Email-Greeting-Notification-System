import { api, restore } from './api.js';
import { $, esc, icons, icon, note, busy } from './ui.js';
const page = document.body.dataset.page;
async function main() {
  let user;
  try {
    user = await restore();
  } catch (err) {
    if (err.status === 401) {
      location.replace('/?expired=1');
      return;
    }
    throw err;
  }
  if (page.startsWith('admin') && user.role !== 'admin') {
    location.replace('/dashboard.html');
    return;
  }
  const nav = $('#nav');
  const link = (key, label, symbol = key) =>
    '<a href="/' +
    key +
    '.html" ' +
    (page === key ? 'aria-current="page"' : '') +
    '>' +
    icon(symbol) +
    esc(label) +
    '</a>';
  nav.innerHTML = [
    ['dashboard', 'Dashboard'],
    ['contacts', 'Contacts'],
    ['templates', 'Templates'],
    ['schedules', 'Schedules'],
    ['birthdays', 'Birthdays'],
    ['logs', 'Delivery logs'],
  ]
    .map((row) => link(...row))
    .join('');
  if (user.role === 'admin')
    nav.insertAdjacentHTML(
      'beforeend',
      '<small>Administration</small>' +
        link('admin', 'Admin dashboard', 'shield') +
        link('admin-users', 'Registered users', 'contacts') +
        link('admin-logs', 'System logs', 'logs'),
    );
  nav.insertAdjacentHTML(
    'beforeend',
    '<button id="logout" type="button">' + icon('logout') + 'Log out</button>',
  );
  $('#logout').onclick = () =>
    busy($('#logout'), async () => {
      await api('/auth/logout', { method: 'POST', auth: false });
      location.replace('/');
    });
  $('#nav-toggle').onclick = (e) => {
    e.currentTarget.setAttribute('aria-expanded', String(nav.classList.toggle('open')));
  };
  $('#identity').innerHTML =
    '<strong>' +
    esc(user.name) +
    '</strong><small>' +
    (user.role === 'admin' ? 'Administrator' : 'User workspace') +
    '</small>';
  icons();
  const modules = {
    contacts: 'contacts',
    templates: 'templates',
    schedules: 'schedules',
    birthdays: 'birthdays',
    logs: 'reports',
    'admin-logs': 'reports',
    'admin-users': 'reports',
    admin: 'dashboard',
    dashboard: 'dashboard',
  };
  await (await import('./' + modules[page] + '.js')).load(page);
}
main().catch((err) => {
  $('#view').textContent = '';
  note(err.message, true);
});

import { api } from './api.js';
export const $ = (selector, root = document) => root.querySelector(selector);
export const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
  );
const paths = {
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  shield:
    '<path d="M12 2 3.5 5.5v6c0 5.2 5 8.6 8.5 10.5 3.5-1.9 8.5-5.3 8.5-10.5v-6z"/><path d="m9 12 2 2 4-4"/>',
  dashboard:
    '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  contacts:
    '<circle cx="9" cy="7" r="3.5"/><path d="M2 21v-3a7 7 0 0 1 14 0v3M16 4a3.5 3.5 0 0 1 0 7m2 3a6 6 0 0 1 4 6"/>',
  templates: '<path d="M5 2h9l5 5v15H5zM14 2v6h5M8 13h8m-8 4h6"/>',
  schedules: '<rect x="2.5" y="5" width="19" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 11h18"/>',
  birthdays:
    '<path d="M3 15h18v6H3zM5 15V9h14v6M8 6V4m4 2V2m4 4V4m-11 8c2 2 3 2 5 0 2 2 3 2 5 0 2 2 3 2 4 0"/>',
  logs: '<rect x="2.5" y="4" width="19" height="16" rx="2"/><path d="m3 6 9 7 9-7"/>',
  send: '<path d="m2 10 20-7-7 19-4-8zM11 14 22 3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 3"/>',
  alert: '<path d="M12 3 1.5 21h21zM12 9v5m0 2v1"/>',
  logout: '<path d="M10 3H3v18h7m-3-9h15m-5-5 5 5-5 5"/>',
  eye: '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="2.5"/>',
  upload: '<path d="M12 16V2m-5 5 5-5 5 5M3 15v6h18v-6"/>',
};
export function icon(name) {
  return (
    '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
    (paths[name] || paths.logs) +
    '</svg>'
  );
}
export function icons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    el.innerHTML = icon(el.dataset.icon);
  });
}
export function note(message, error = false, el = $('dialog[open] .form-note') || $('#notice')) {
  el.hidden = !message;
  el.textContent = message;
  el.classList.toggle('error', error);
}
export async function busy(button, fn) {
  if (button?.disabled) return;
  if (button) button.disabled = true;
  try {
    await fn();
  } catch (err) {
    note(err.message, true);
  } finally {
    if (button) button.disabled = false;
  }
}
export function action(label, fn, style = 'text-button') {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.className = style;
  b.addEventListener('click', () => busy(b, fn));
  return b;
}
export function actions(...buttons) {
  const el = document.createElement('div');
  el.className = 'actions';
  el.append(...buttons);
  return el;
}
export function table(headers, rows, empty = 'No records found.') {
  const box = document.createElement('div');
  box.className = 'table-box';
  if (!rows.length) {
    box.innerHTML = '<p class="empty"></p>';
    box.firstChild.textContent = empty;
    return box;
  }
  const grid = document.createElement('table');
  const head = grid.createTHead().insertRow();
  headers.forEach((h) => {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = h;
    head.append(th);
  });
  const body = grid.createTBody();
  rows.forEach((values) => {
    const tr = body.insertRow();
    values.forEach((v) => {
      const td = tr.insertCell();
      if (v instanceof Node) td.append(v);
      else td.textContent = v ?? '—';
    });
  });
  box.append(grid);
  return box;
}
export function badge(value, label = value) {
  const el = document.createElement('span');
  el.className = 'badge ' + value;
  el.textContent = label;
  return el;
}
export function stamp(value, zone) {
  return value
    ? new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'medium',
        timeStyle: 'short',
        ...(zone ? { timeZone: zone } : {}),
      }).format(new Date(value))
    : '—';
}
export function option(value, label, chosen) {
  return (
    '<option value="' +
    esc(value) +
    '" ' +
    (value === chosen ? 'selected' : '') +
    '>' +
    esc(label) +
    '</option>'
  );
}
export function options(rows, chosen) {
  return rows.map((r) => option(r._id, r.name, chosen)).join('');
}
export function modal(title, html) {
  const el = document.createElement('dialog');
  el.setAttribute('aria-label', title);
  el.innerHTML =
    '<div class="row"><h2>' +
    esc(title) +
    '</h2><button type="button" aria-label="Close dialog">×</button></div><p class="form-note" role="status" hidden></p>' +
    html;
  $('.row button', el).onclick = () => el.close();
  el.addEventListener('close', () => el.remove());
  document.body.append(el);
  el.showModal();
  return el;
}
export function submit(form, fn) {
  form.onsubmit = (e) => {
    e.preventDefault();
    busy(e.submitter || $('button[type=submit]', form), () => fn(new FormData(form)));
  };
}
export const values = (formData) => Object.fromEntries(formData);
export function pager(result, change) {
  const el = document.createElement('div');
  el.className = 'pager';
  const max = Math.max(1, Math.ceil(result.total / result.limit));
  const prev = action('Previous', () => change(result.page - 1), 'secondary'),
    next = action('Next', () => change(result.page + 1), 'secondary');
  prev.disabled = result.page <= 1;
  next.disabled = result.page >= max;
  el.append(prev, 'Page ' + result.page + ' of ' + max + ' · ' + result.total + ' records', next);
  return el;
}
export function query(data) {
  return new URLSearchParams(
    Object.entries(data).filter(([, v]) => v !== undefined && v !== null && v !== ''),
  ).toString();
}
export async function allContacts() {
  let page = 1,
    items = [];
  for (;;) {
    const result = await api('/contacts?limit=100&page=' + page++);
    items.push(...result.items);
    if (items.length >= result.total || !result.items.length) return items;
  }
}
export function metrics(entries) {
  return (
    '<div class="metrics">' +
    entries
      .map(
        ([symbol, label, n]) =>
          '<div class="metric"><i>' +
          icon(symbol) +
          '</i><span>' +
          esc(label) +
          '</span><strong>' +
          Number(n).toLocaleString() +
          '</strong></div>',
      )
      .join('') +
    '</div>'
  );
}
export const view = () => $('#view');

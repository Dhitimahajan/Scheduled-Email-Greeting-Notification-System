import { api } from './api.js';
import { $, icons, note, submit, values } from './ui.js';
icons();
const form = $('#auth'),
  signup = form.dataset.mode === 'signup';
if (new URLSearchParams(location.search).has('created'))
  note('Account created. Log in to open your workspace.');
if (new URLSearchParams(location.search).has('expired'))
  note('Your session expired. Please log in again.');
for (const button of document.querySelectorAll('.show')) {
  button.onclick = () => {
    const input = button.previousElementSibling;
    input.type = input.type === 'password' ? 'text' : 'password';
    button.setAttribute('aria-label', (input.type === 'password' ? 'Show' : 'Hide') + ' password');
    button.setAttribute('aria-pressed', String(input.type === 'text'));
  };
}
submit(form, async (fields) => {
  const body = values(fields);
  note('');
  if (signup) {
    if (body.password !== body.confirm) throw new Error('Passwords must match.');
    if (!/[A-Za-z]/.test(body.password) || !/\d/.test(body.password))
      throw new Error('Include a letter and a number in your password.');
    delete body.confirm;
    await api('/auth/signup', { method: 'POST', body, auth: false });
    location.assign('/?created=1');
  } else {
    const data = await api('/auth/login', { method: 'POST', body, auth: false });
    location.assign(data.user.role === 'admin' ? '/admin.html' : '/dashboard.html');
  }
});

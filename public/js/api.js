let token, pendingRefresh;
async function request(path, options = {}) {
  const response = await fetch(path, { ...options, credentials: 'same-origin' });
  const json = await response
    .json()
    .catch(() => ({ message: 'Unexpected response. Please try again.' }));
  if (!response.ok) throw Object.assign(new Error(json.message), { status: response.status });
  return json.data;
}
export function restore() {
  if (!pendingRefresh)
    pendingRefresh = request('/auth/refresh', { method: 'POST' })
      .then((data) => {
        token = data.accessToken;
        return data.user;
      })
      .finally(() => {
        pendingRefresh = null;
      });
  return pendingRefresh;
}
export async function api(path, { method = 'GET', body, headers = {}, auth = true } = {}) {
  const options = { method, headers: { ...headers } };
  if (body instanceof FormData) options.body = body;
  else if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  if (auth) options.headers.Authorization = 'Bearer ' + token;
  try {
    return await request(path, options);
  } catch (err) {
    if (!auth || err.status !== 401) throw err;
    try {
      await restore();
    } catch (refreshError) {
      if (refreshError.status === 401) location.replace('/?expired=1');
      throw refreshError;
    }
    options.headers.Authorization = 'Bearer ' + token;
    return request(path, options);
  }
}
export async function downloadSample() {
  await restore();
  const response = await fetch('/samples/contacts.xlsx', {
    headers: { Authorization: 'Bearer ' + token },
  });
  if (!response.ok) throw new Error('Sample download failed.');
  const url = URL.createObjectURL(await response.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = 'contacts.xlsx';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

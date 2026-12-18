// fetch wrapper: JSON in and out, the ETag on reads, and one error shape
export async function api(path, { method = 'GET', body, headers = {}, redirectOn401 = true } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return { data: null, etag: null };
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && redirectOn401 && !location.hash.startsWith('#/login')) {
    location.hash = `#/login?next=${encodeURIComponent(location.hash || '#/')}`;
  }
  if (!res.ok) {
    throw Object.assign(new Error(data.error?.message || 'Request failed'), {
      status: res.status, code: data.error?.code, details: data.error?.details, data,
    });
  }
  return { data, etag: res.headers.get('ETag') };
}

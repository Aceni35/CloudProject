// Tiny API client. BASE is empty by default: in dev Vite proxies /api, and in
// prod nginx proxies /api — so the same relative paths work everywhere.
// Every request sends credentials so the auth cookie flows.
const BASE = import.meta.env.VITE_API_BASE || ''

// URL that streams an S3 object through the backend. The httpOnly auth cookie
// rides along automatically, so plain <img>/download links stay authorized.
export const fileUrl = (key) => `${BASE}/api/file?key=${encodeURIComponent(key)}`

async function asJson(res) {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    const err = new Error(body.error || `Request failed (${res.status})`)
    err.status = res.status
    throw err
  }
  return res.status === 204 ? null : res.json()
}

const json = (method, path, data) =>
  fetch(`${BASE}${path}`, {
    method,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }).then(asJson)

// ---- auth ----
export const register = (email, password) => json('POST', '/api/auth/register', { email, password })
export const login = (email, password) => json('POST', '/api/auth/login', { email, password })
export const logout = () => fetch(`${BASE}/api/auth/logout`, { method: 'POST', credentials: 'include' }).then(asJson)
export const me = () => fetch(`${BASE}/api/auth/me`, { credentials: 'include' }).then(asJson)

// ---- images ----
export const listImages = () => fetch(`${BASE}/api/images`, { credentials: 'include' }).then(asJson)

export function uploadImage(file) {
  const fd = new FormData()
  fd.append('file', file)
  return fetch(`${BASE}/api/images`, { method: 'POST', credentials: 'include', body: fd }).then(asJson)
}

export const processImage = (key, operations) => json('POST', '/api/images/process', { key, operations })

export const deleteImage = (key) =>
  fetch(`${BASE}/api/images?key=${encodeURIComponent(key)}`, {
    method: 'DELETE',
    credentials: 'include',
  }).then(asJson)

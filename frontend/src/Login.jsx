import { useState } from 'react'
import { login, register } from './api'

// Combined sign-in / register screen. On success the backend sets the auth
// cookie and returns the user, which we hand up via onAuth(). onCancel (if
// given) lets the visitor dismiss the screen and keep using the app as a guest.
export default function Login({ onAuth, onCancel }) {
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const fn = mode === 'login' ? login : register
      const { user } = await fn(email.trim(), password)
      onAuth(user)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-screen">
      <form className="auth-card" onSubmit={submit}>
        <h1>☁️ Cloud Image Studio</h1>
        <p className="auth-sub">
          {mode === 'login' ? 'Sign in to continue' : 'Create your account'}
        </p>

        {error && <div className="banner error">{error}</div>}

        <label>
          Email
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={6}
            required
          />
        </label>

        <button className="apply" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Register'}
        </button>

        <button
          type="button"
          className="link"
          onClick={() => {
            setMode(mode === 'login' ? 'register' : 'login')
            setError(null)
          }}
        >
          {mode === 'login' ? 'No account? Register' : 'Have an account? Sign in'}
        </button>

        {onCancel && (
          <button type="button" className="link muted" onClick={onCancel}>
            ← Continue as guest
          </button>
        )}
      </form>
    </div>
  )
}

import { useEffect, useState, useCallback } from 'react'
import { listImages, uploadImage, processImage, deleteImage, fileUrl, me, logout } from './api'
import Login from './Login'
import './App.css'

const DEFAULT_OPS = {
  resizeW: '',
  resizeH: '',
  fit: 'inside',
  rotate: 0,
  grayscale: false,
  blur: 0,
  flip: false,
  flop: false,
  watermark: '',
  format: '',
}

// Turn the form state into the operations payload the API expects,
// omitting anything left at its default so we don't send no-op transforms.
function buildOperations(o) {
  const ops = {}
  if (o.resizeW || o.resizeH) {
    ops.resize = { fit: o.fit }
    if (o.resizeW) ops.resize.width = Number(o.resizeW)
    if (o.resizeH) ops.resize.height = Number(o.resizeH)
  }
  if (Number(o.rotate)) ops.rotate = Number(o.rotate)
  if (o.grayscale) ops.grayscale = true
  if (Number(o.blur)) ops.blur = Number(o.blur)
  if (o.flip) ops.flip = true
  if (o.flop) ops.flop = true
  if (o.watermark.trim()) ops.watermark = o.watermark.trim()
  if (o.format) ops.format = o.format
  return ops
}

const prettySize = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`)

export default function App() {
  const [user, setUser] = useState(null)
  const [authChecked, setAuthChecked] = useState(false)
  const [showLogin, setShowLogin] = useState(false)

  const [images, setImages] = useState([])
  const [selected, setSelected] = useState(null)
  const [ops, setOps] = useState(DEFAULT_OPS)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  // On load, ask the API who we are (the cookie does the talking).
  useEffect(() => {
    me()
      .then(({ user }) => setUser(user))
      .catch(() => setUser(null))
      .finally(() => setAuthChecked(true))
  }, [])

  const refresh = useCallback(async () => {
    try {
      setImages(await listImages())
    } catch (e) {
      if (e.status === 401) setUser(null)
      else setError(e.message)
    }
  }, [])

  // Load the saved gallery when logged in; clear it on logout. Guest uploads
  // are appended to local state and intentionally not reloaded (= not remembered).
  useEffect(() => {
    if (user) refresh()
    else setImages([])
  }, [user, refresh])

  const setOp = (patch) => setOps((prev) => ({ ...prev, ...patch }))

  // Any 401 mid-session means the cookie expired → bounce to login.
  const handleError = (e) => (e.status === 401 ? setUser(null) : setError(e.message))

  async function onUpload(file) {
    if (!file) return
    setError(null)
    setBusy(true)
    try {
      const created = await uploadImage(file)
      setImages((prev) => [created, ...prev.filter((i) => i.key !== created.key)])
      setSelected(created)
      setResult(null)
      setOps(DEFAULT_OPS)
    } catch (e) {
      handleError(e)
    } finally {
      setBusy(false)
    }
  }

  async function onProcess() {
    if (!selected) return
    setError(null)
    setBusy(true)
    try {
      setResult(await processImage(selected.key, buildOperations(ops)))
    } catch (e) {
      handleError(e)
    } finally {
      setBusy(false)
    }
  }

  async function onDelete(key, e) {
    e.stopPropagation()
    try {
      await deleteImage(key)
      setImages((prev) => prev.filter((i) => i.key !== key))
      if (selected?.key === key) {
        setSelected(null)
        setResult(null)
      }
    } catch (err) {
      handleError(err)
    }
  }

  async function onLogout() {
    await logout().catch(() => {})
    setUser(null)
    setImages([])
    setSelected(null)
    setResult(null)
  }

  if (!authChecked) return <div className="app loading">Loading…</div>
  if (showLogin && !user)
    return (
      <Login
        onAuth={(u) => {
          setShowLogin(false)
          setUser(u)
        }}
        onCancel={() => setShowLogin(false)}
      />
    )

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <h1>☁️ Cloud Image Studio</h1>
          <p>Upload to S3 · transform in a container on EC2 · auto-thumbnail via Lambda</p>
        </div>
        <div className="userbox">
          {user ? (
            <>
              <span className="email">{user.email}</span>
              <button className="link" onClick={onLogout}>
                Log out
              </button>
            </>
          ) : (
            <>
              <span className="guest-note">Guest — images aren’t saved</span>
              <button className="link" onClick={() => setShowLogin(true)}>
                Sign in / Register
              </button>
            </>
          )}
        </div>
      </header>

      {error && <div className="banner error">{error}</div>}

      <div className="layout">
        {/* Upload + gallery */}
        <aside className="panel gallery">
          <label className={`dropzone ${busy ? 'disabled' : ''}`}>
            <input
              type="file"
              accept="image/*"
              disabled={busy}
              onChange={(e) => onUpload(e.target.files[0])}
            />
            <span>＋ Upload image</span>
          </label>

          <h3>Your uploads ({images.length})</h3>
          <ul className="thumbs">
            {images.map((img) => (
              <li
                key={img.key}
                className={selected?.key === img.key ? 'active' : ''}
                onClick={() => {
                  setSelected(img)
                  setResult(null)
                  setOps(DEFAULT_OPS)
                }}
              >
                <img src={fileUrl(img.key)} alt={img.name} loading="lazy" />
                <div className="meta">
                  <span className="name">{img.name}</span>
                  <span className="sub">{prettySize(img.size)}</span>
                </div>
                <button className="del" title="Delete" onClick={(e) => onDelete(img.key, e)}>
                  ✕
                </button>
              </li>
            ))}
            {images.length === 0 && <li className="empty">No images yet — upload one.</li>}
          </ul>
        </aside>

        {/* Controls */}
        <section className="panel controls">
          <h3>Operations</h3>
          {!selected && <p className="hint">Select an image on the left to start editing.</p>}

          <fieldset disabled={!selected || busy}>
            <div className="row">
              <label>
                Width
                <input
                  type="number"
                  min="1"
                  placeholder="auto"
                  value={ops.resizeW}
                  onChange={(e) => setOp({ resizeW: e.target.value })}
                />
              </label>
              <label>
                Height
                <input
                  type="number"
                  min="1"
                  placeholder="auto"
                  value={ops.resizeH}
                  onChange={(e) => setOp({ resizeH: e.target.value })}
                />
              </label>
              <label>
                Fit
                <select value={ops.fit} onChange={(e) => setOp({ fit: e.target.value })}>
                  {['inside', 'cover', 'contain', 'fill', 'outside'].map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="row">
              <label>
                Rotate ({ops.rotate}°)
                <input
                  type="range"
                  min="-180"
                  max="180"
                  step="90"
                  value={ops.rotate}
                  onChange={(e) => setOp({ rotate: e.target.value })}
                />
              </label>
              <label>
                Blur ({ops.blur})
                <input
                  type="range"
                  min="0"
                  max="30"
                  step="1"
                  value={ops.blur}
                  onChange={(e) => setOp({ blur: e.target.value })}
                />
              </label>
            </div>

            <div className="row checks">
              <label className="check">
                <input
                  type="checkbox"
                  checked={ops.grayscale}
                  onChange={(e) => setOp({ grayscale: e.target.checked })}
                />
                Grayscale
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={ops.flip}
                  onChange={(e) => setOp({ flip: e.target.checked })}
                />
                Flip (vertical)
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={ops.flop}
                  onChange={(e) => setOp({ flop: e.target.checked })}
                />
                Flop (horizontal)
              </label>
            </div>

            <div className="row">
              <label className="grow">
                Watermark text
                <input
                  type="text"
                  placeholder="e.g. © 2026"
                  value={ops.watermark}
                  onChange={(e) => setOp({ watermark: e.target.value })}
                />
              </label>
              <label>
                Format
                <select value={ops.format} onChange={(e) => setOp({ format: e.target.value })}>
                  <option value="">keep original</option>
                  {['jpeg', 'png', 'webp', 'avif'].map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <button className="apply" onClick={onProcess} disabled={!selected || busy}>
              {busy ? 'Processing…' : 'Apply & save to S3'}
            </button>
          </fieldset>
        </section>

        {/* Preview */}
        <section className="panel preview">
          <h3>Preview</h3>
          <div className="compare">
            <figure>
              <figcaption>Original</figcaption>
              {selected ? (
                <img src={fileUrl(selected.key)} alt="original" />
              ) : (
                <div className="placeholder">—</div>
              )}
            </figure>
            <figure>
              <figcaption>Result</figcaption>
              {result ? (
                <>
                  <img src={fileUrl(result.key)} alt="result" />
                  <a className="download" href={fileUrl(result.key)} download={result.name}>
                    ⬇ Download ({prettySize(result.size)})
                  </a>
                </>
              ) : (
                <div className="placeholder">Apply an operation</div>
              )}
            </figure>
          </div>
        </section>
      </div>
    </div>
  )
}

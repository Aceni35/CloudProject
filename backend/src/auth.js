import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { config } from './config.js';

export function signToken(sub, extra = {}) {
  return jwt.sign({ sub: String(sub), ...extra }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });
}

// Store the JWT in an httpOnly cookie. This keeps it out of JS (XSS-safe) and,
// crucially, lets plain <img src> / download links stay authenticated — the
// browser attaches the cookie automatically on same-origin requests.
export function setAuthCookie(res, token) {
  res.cookie(config.cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(config.cookieName);
}

function readUserId(req) {
  const header = req.headers.authorization;
  const bearer = header?.startsWith('Bearer ') ? header.slice(7) : null;
  const token = req.cookies?.[config.cookieName] || bearer;
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    return payload.guest ? null : payload.sub;
  } catch {
    return null;
  }
}

// Strict gate: must be a logged-in user (used by /api/auth/me).
export function requireAuth(req, res, next) {
  const userId = readUserId(req);
  if (!userId) return res.status(401).json({ error: 'Authentication required' });
  req.userId = userId;
  next();
}

// Optional identity: never rejects. Resolves req.ownerId + req.isGuest.
//  - logged-in user  -> ownerId = userId,           isGuest = false
//  - returning guest  -> ownerId = "guest-<gid>",   isGuest = true
//  - brand-new guest  -> mints a signed guest cookie, then as above
// ownerId is what namespaces S3 keys, so guests get the same isolation as users
// but without any account or database record.
export function withIdentity(req, res, next) {
  const userId = readUserId(req);
  if (userId) {
    req.ownerId = userId;
    req.isGuest = false;
    return next();
  }

  const guestToken = req.cookies?.[config.guestCookieName];
  if (guestToken) {
    try {
      const payload = jwt.verify(guestToken, config.jwtSecret);
      req.ownerId = `guest-${payload.sub}`;
      req.isGuest = true;
      return next();
    } catch {
      /* expired/invalid → mint a fresh one below */
    }
  }

  const gid = randomUUID();
  res.cookie(config.guestCookieName, signToken(gid, { guest: true }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    maxAge: 24 * 60 * 60 * 1000,
  });
  req.ownerId = `guest-${gid}`;
  req.isGuest = true;
  next();
}

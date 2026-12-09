import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { pruneExpiredSessions, readDb, writeDb } from './store.ts';

const SESSION_COOKIE = 'alder_sid';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days across devices
const SESSION_SLIDING_WINDOW_MS = 6 * 24 * 60 * 60 * 1000; // Renew when < 6 days remaining
const MAX_CONCURRENT_SESSIONS = 12;
const RATE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_LOGIN_ATTEMPTS = 12;

interface RateEntry {
  count: number;
  resetAt: number;
}

const loginRateMap = new Map<string, RateEntry>();

// Ephemeral in-memory salt/hash for environment-configured credentials (never written to disk)
let envCredentialCache: {
  rawKey: string;
  username: string;
  salt: string;
  passwordHash: string;
} | null = null;

export function hashPasswordScrypt(password: string, salt: string): string {
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return derived.toString('hex');
}

export function verifyPasswordScrypt(password: string, salt: string, expectedHex: string): boolean {
  try {
    const actual = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function getEnvCredentials(): { username: string; salt: string; passwordHash: string } | null {
  const username = (process.env.OWNER_USERNAME ?? '').trim();
  const password = process.env.OWNER_PASSWORD ?? '';
  if (!username || !password) return null;

  const cacheKey = `${username.length}:${sha256Hex(`${username}\0${password}`)}`;
  if (envCredentialCache && envCredentialCache.rawKey === cacheKey) {
    return envCredentialCache;
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = hashPasswordScrypt(password, salt);
  envCredentialCache = { rawKey: cacheKey, username, salt, passwordHash };
  return envCredentialCache;
}

export function hasConfiguredCredentials(): {
  configured: boolean;
  usesEnvCredentials: boolean;
} {
  if (getEnvCredentials()) {
    return { configured: true, usesEnvCredentials: true };
  }
  const db = readDb();
  return { configured: Boolean(db.owner), usesEnvCredentials: false };
}

export function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = loginRateMap.get(ip);
  if (!entry || entry.resetAt <= now) {
    loginRateMap.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= MAX_LOGIN_ATTEMPTS) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export function resetLoginRateLimit(ip: string): void {
  loginRateMap.delete(ip);
}

export function verifyOwnerLogin(usernameInput: string, passwordInput: string): {
  ok: boolean;
  username?: string;
} {
  const cleanUser = usernameInput.trim();
  if (!cleanUser || !passwordInput) return { ok: false };

  // Configured process.env credentials always take precedence
  const envCred = getEnvCredentials();
  if (envCred) {
    const userMatch =
      cleanUser.toLowerCase().length === envCred.username.toLowerCase().length &&
      crypto.timingSafeEqual(
        Buffer.from(cleanUser.toLowerCase(), 'utf8'),
        Buffer.from(envCred.username.toLowerCase(), 'utf8')
      );
    const passMatch = verifyPasswordScrypt(passwordInput, envCred.salt, envCred.passwordHash);
    if (userMatch && passMatch) {
      return { ok: true, username: envCred.username };
    }
    return { ok: false };
  }

  const db = readDb();
  if (!db.owner) return { ok: false };

  const userMatch =
    cleanUser.toLowerCase().length === db.owner.username.toLowerCase().length &&
    crypto.timingSafeEqual(
      Buffer.from(cleanUser.toLowerCase(), 'utf8'),
      Buffer.from(db.owner.username.toLowerCase(), 'utf8')
    );
  const passMatch = verifyPasswordScrypt(passwordInput, db.owner.salt, db.owner.passwordHash);
  if (userMatch && passMatch) {
    return { ok: true, username: db.owner.username };
  }
  return { ok: false };
}

export function createSession(username: string): string {
  const db = readDb();
  pruneExpiredSessions(db);
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256Hex(token);
  db.sessions.push({
    tokenHash,
    username,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  // Keep up to MAX_CONCURRENT_SESSIONS concurrent devices for single owner
  if (db.sessions.length > MAX_CONCURRENT_SESSIONS) {
    db.sessions = db.sessions.slice(-MAX_CONCURRENT_SESSIONS);
  }
  writeDb(db);
  return token;
}

export function revokeSession(token: string | null): void {
  if (!token) return;
  const db = readDb();
  const targetHash = sha256Hex(token);
  db.sessions = db.sessions.filter((s) => s.tokenHash !== targetHash);
  writeDb(db);
}

export function revokeAllSessions(): void {
  const db = readDb();
  db.sessions = [];
  writeDb(db);
}

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function extractSessionToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer.length >= 32) return bearer;
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE];
  if (cookieToken && cookieToken.length >= 32) return cookieToken;
  return null;
}

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') return true;
  return req.secure;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAgeSec}`,
    'HttpOnly',
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'Max-Age=0', 'HttpOnly'];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function getAuthenticatedSession(req: Request): { username: string; token: string } | null {
  const token = extractSessionToken(req);
  if (!token) return null;
  const db = readDb();
  pruneExpiredSessions(db);
  const now = Date.now();
  const tokenHash = sha256Hex(token);
  const match = db.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > now);
  if (!match) return null;
  if (match.expiresAt - now < SESSION_SLIDING_WINDOW_MS) {
    match.expiresAt = now + SESSION_TTL_MS;
    writeDb(db);
  }
  return { username: match.username, token };
}

export function requireCsrfHeader(req: Request, res: Response, next: NextFunction): void {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    if (req.headers['x-requested-with'] !== 'AlderApp') {
      res.status(403).json({ error: 'Invalid request origin header.' });
      return;
    }
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const session = getAuthenticatedSession(req);
  if (!session) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  (req as Request & { authUser?: string }).authUser = session.username;
  next();
}

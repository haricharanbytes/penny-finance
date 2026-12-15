import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import {
  getUserWorkspaceSlot,
  pruneExpiredSessions,
  readDb,
  type StoredUserAccount,
  writeDb,
} from './store.ts';
import { createEmptyWorkspace } from '../src/data/seedData.ts';

const SESSION_COOKIE = 'alder_sid';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24-hour server-side sliding session lifetime
const SESSION_SLIDING_WINDOW_MS = 20 * 60 * 60 * 1000; // Renew sliding session when < 20h left
const MAX_CONCURRENT_SESSIONS_PER_USER = 12;
const RATE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_FAILED_ATTEMPTS = 15;
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface RateEntry {
  count: number;
  resetAt: number;
}

const loginRateMap = new Map<string, RateEntry>();

let ephemeralSigningKey: Buffer | null = null;
const revokedSignedTokens = new Map<string, number>();

export function resetEphemeralSigningKeyForTests(): void {
  ephemeralSigningKey = null;
}

function getSessionSigningKey(): Buffer {
  const configured = (process.env.SESSION_SECRET ?? '').trim();
  if (configured.length > 0) {
    return crypto.createHash('sha256').update(configured).digest();
  }

  // Derive consistently across all serverless containers when shared remote DB credentials are configured
  const remoteToken = (
    process.env.UPSTASH_REDIS_REST_TOKEN ??
    process.env.KV_REST_API_TOKEN ??
    ''
  ).trim();
  if (remoteToken.length > 0) {
    return crypto.createHmac('sha256', remoteToken).update('alder-session-signing-v1').digest();
  }

  const envOwnerPassword = (process.env.OWNER_PASSWORD ?? '').trim();
  if (envOwnerPassword.length > 0) {
    return crypto
      .createHmac('sha256', envOwnerPassword)
      .update('alder-owner-session-signing-v1')
      .digest();
  }

  // Persist a runtime-generated 256-bit random key in the database so server restarts share the same key
  try {
    const db = readDb();
    if (db.sessionSigningKey && /^[a-f0-9]{64}$/i.test(db.sessionSigningKey)) {
      return Buffer.from(db.sessionSigningKey, 'hex');
    }
    const generated = crypto.randomBytes(32);
    db.sessionSigningKey = generated.toString('hex');
    writeDb(db);
    return generated;
  } catch {
    if (!ephemeralSigningKey) {
      ephemeralSigningKey = crypto.randomBytes(32);
    }
    return ephemeralSigningKey;
  }
}

function signSessionToken(username: string, expiresAt: number): string {
  const payload = JSON.stringify({
    u: username,
    exp: expiresAt,
    jti: crypto.randomBytes(16).toString('hex'),
  });
  const payloadB64 = Buffer.from(payload, 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', getSessionSigningKey())
    .update(payloadB64)
    .digest('base64url');
  return `v1.${payloadB64}.${sigB64}`;
}

function verifySignedSessionToken(token: string): { username: string; expiresAt: number } | null {
  if (!token.startsWith('v1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;
  try {
    const expectedSig = crypto
      .createHmac('sha256', getSessionSigningKey())
      .update(payloadB64)
      .digest();
    const providedSig = Buffer.from(sigB64, 'base64url');
    if (expectedSig.length !== providedSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;

    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      u?: unknown;
      exp?: unknown;
    };
    if (
      typeof decoded.u !== 'string' ||
      decoded.u.trim().length === 0 ||
      typeof decoded.exp !== 'number' ||
      !Number.isFinite(decoded.exp) ||
      decoded.exp <= Date.now()
    ) {
      return null;
    }
    return { username: decoded.u, expiresAt: decoded.exp };
  } catch {
    return null;
  }
}

function pruneRevokedSignedTokens(): void {
  const now = Date.now();
  for (const [hash, exp] of revokedSignedTokens.entries()) {
    if (exp <= now) {
      revokedSignedTokens.delete(hash);
    }
  }
}

// Pre-hashed default owner credential (salted scrypt digest only; plaintext password is never stored in code)
const CONFIGURED_OWNER_HASH = {
  username: 'charan',
  displayName: 'Charan',
  salt: 'a416560054a857c66109793c1fc03959',
  passwordHash:
    'df92293c683a7944c6f4b58243e752f20ad080fcd577c2d6a6a3f1e70e3816244b54ba21a4ffdcada89adfa933d0ad55710e2c82619d930e75f62c564edbcec7',
} as const;

export function getConfiguredOwnerHash(): {
  username: string;
  displayName: string;
  salt: string;
  passwordHash: string;
} {
  return {
    username: CONFIGURED_OWNER_HASH.username,
    displayName: CONFIGURED_OWNER_HASH.displayName,
    salt: CONFIGURED_OWNER_HASH.salt,
    passwordHash: CONFIGURED_OWNER_HASH.passwordHash,
  };
}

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

export function generateRecoveryCode(): string {
  const bytes = crypto.randomBytes(12);
  let chars = '';
  for (let i = 0; i < 12; i += 1) {
    chars += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length];
  }
  return `ALDER-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function normalizeRecoveryAnswer(answer: string): string {
  return answer.trim().replace(/\s+/g, ' ').toLowerCase();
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
  return { configured: true, usesEnvCredentials: false };
}

export function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = loginRateMap.get(ip);
  if (!entry || entry.resetAt <= now) {
    if (entry) loginRateMap.delete(ip);
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= MAX_FAILED_ATTEMPTS) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordLoginFailure(ip: string): void {
  const now = Date.now();
  const entry = loginRateMap.get(ip);
  if (!entry || entry.resetAt <= now) {
    loginRateMap.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return;
  }
  entry.count += 1;
}

export function resetLoginRateLimit(ip: string): void {
  loginRateMap.delete(ip);
}

function constantTimeEqualsIgnoreCase(a: string, b: string): boolean {
  const left = Buffer.from(a.toLowerCase(), 'utf8');
  const right = Buffer.from(b.toLowerCase(), 'utf8');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function verifyAgainstCredential(
  cleanUser: string,
  passwordInput: string,
  cred: { username: string; salt: string; passwordHash: string }
): boolean {
  const userMatch = constantTimeEqualsIgnoreCase(cleanUser, cred.username);
  const trimmedPassword = passwordInput.trim();
  const passMatch =
    verifyPasswordScrypt(passwordInput, cred.salt, cred.passwordHash) ||
    (trimmedPassword !== passwordInput &&
      trimmedPassword.length > 0 &&
      verifyPasswordScrypt(trimmedPassword, cred.salt, cred.passwordHash));
  return userMatch && passMatch;
}

function findUserAccount(users: StoredUserAccount[], usernameInput: string): StoredUserAccount | undefined {
  const clean = usernameInput.trim().toLowerCase();
  if (!clean) return undefined;
  return users.find((u) => u.username.toLowerCase() === clean);
}

export function getAccountMetadata(username: string): {
  username: string;
  displayName: string;
  hasRecoverySetup: boolean;
  recoveryQuestion?: string;
} {
  const db = readDb();
  const user = findUserAccount(db.users, username);
  if (user) {
    return {
      username: user.username,
      displayName: user.displayName || user.username,
      hasRecoverySetup: Boolean(user.recoveryAnswerHash || user.recoveryCodeHash),
      recoveryQuestion: user.recoveryQuestion,
    };
  }
  return {
    username,
    displayName:
      username.toLowerCase() === CONFIGURED_OWNER_HASH.username.toLowerCase()
        ? CONFIGURED_OWNER_HASH.displayName
        : username,
    hasRecoverySetup: false,
  };
}

export function validateUsernameInput(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const username = typeof raw === 'string' ? raw.trim() : '';
  if (username.length < 3 || username.length > 50 || !/^[a-zA-Z0-9._@-]+$/.test(username)) {
    return {
      ok: false,
      error: 'Username must be 3–50 characters (letters, numbers, dot, underscore, hyphen, or @).',
    };
  }
  return { ok: true, value: username };
}

export function validatePasswordInput(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const password = typeof raw === 'string' ? raw : '';
  if (password.length < 8 || password.length > 128) {
    return { ok: false, error: 'Password must be between 8 and 128 characters.' };
  }
  return { ok: true, value: password };
}

export interface RegisterAccountResult {
  ok: boolean;
  error?: string;
  status?: number;
  username?: string;
  displayName?: string;
  recoveryCode?: string;
}

export function registerUserAccount(params: {
  username: unknown;
  password: unknown;
  displayName?: unknown;
  recoveryQuestion?: unknown;
  recoveryAnswer?: unknown;
}): RegisterAccountResult {
  const userCheck = validateUsernameInput(params.username);
  if (!userCheck.ok) {
    return { ok: false, status: 400, error: userCheck.error };
  }
  const passCheck = validatePasswordInput(params.password);
  if (!passCheck.ok) {
    return { ok: false, status: 400, error: passCheck.error };
  }

  const username = userCheck.value;
  const password = passCheck.value;
  const displayName =
    typeof params.displayName === 'string' && params.displayName.trim().length >= 2
      ? params.displayName.trim().slice(0, 80)
      : username;

  const recoveryQuestion =
    typeof params.recoveryQuestion === 'string' ? params.recoveryQuestion.trim().slice(0, 160) : '';
  const recoveryAnswerRaw =
    typeof params.recoveryAnswer === 'string' ? params.recoveryAnswer.trim().slice(0, 120) : '';

  if (recoveryQuestion && recoveryAnswerRaw.length < 2) {
    return {
      ok: false,
      status: 400,
      error: 'Please enter a recovery answer (at least 2 characters) for your chosen security question.',
    };
  }
  if (recoveryAnswerRaw && recoveryQuestion.length < 5) {
    return {
      ok: false,
      status: 400,
      error: 'Please choose or enter a security question (at least 5 characters).',
    };
  }

  const db = readDb();
  const normalizedLower = username.toLowerCase();
  const existingUser = findUserAccount(db.users, username);
  const matchesBuiltInOwner = normalizedLower === CONFIGURED_OWNER_HASH.username.toLowerCase();
  const envCred = getEnvCredentials();
  const matchesEnv = Boolean(envCred && envCred.username.toLowerCase() === normalizedLower);

  if (existingUser || matchesBuiltInOwner || matchesEnv) {
    return {
      ok: false,
      status: 409,
      error: 'That username is already registered. Sign in with it or choose a different username.',
    };
  }

  const nowIso = new Date().toISOString();
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = hashPasswordScrypt(password, salt);

  const recoveryCode = generateRecoveryCode();
  const recoveryCodeSalt = crypto.randomBytes(16).toString('hex');
  const recoveryCodeHash = hashPasswordScrypt(normalizeRecoveryCode(recoveryCode), recoveryCodeSalt);

  let recoveryAnswerSalt: string | undefined;
  let recoveryAnswerHash: string | undefined;
  if (recoveryQuestion && recoveryAnswerRaw) {
    recoveryAnswerSalt = crypto.randomBytes(16).toString('hex');
    recoveryAnswerHash = hashPasswordScrypt(
      normalizeRecoveryAnswer(recoveryAnswerRaw),
      recoveryAnswerSalt
    );
  }

  const newUser: StoredUserAccount = {
    id: `usr-${crypto.randomBytes(8).toString('hex')}`,
    username,
    displayName,
    salt,
    passwordHash,
    recoveryQuestion: recoveryQuestion || undefined,
    recoveryAnswerSalt,
    recoveryAnswerHash,
    recoveryCodeSalt,
    recoveryCodeHash,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.users.push(newUser);
  // Initialize a fresh ₹0 isolated workspace for this new user
  db.userWorkspaces[normalizedLower] = {
    workspace: createEmptyWorkspace(displayName, ''),
    revision: 0,
    updatedAt: nowIso,
    appliedMutationIds: [],
  };
  writeDb(db);

  return {
    ok: true,
    username: newUser.username,
    displayName: newUser.displayName,
    recoveryCode,
  };
}

export function verifyOwnerLogin(usernameInput: string, passwordInput: string): {
  ok: boolean;
  username?: string;
  displayName?: string;
} {
  const cleanUser = usernameInput.trim();
  if (!cleanUser || !passwordInput) return { ok: false };

  const db = readDb();

  // 1. Check registered accounts in db.users first
  const user = findUserAccount(db.users, cleanUser);
  if (user) {
    if (verifyAgainstCredential(cleanUser, passwordInput, user)) {
      return { ok: true, username: user.username, displayName: user.displayName };
    }
    return { ok: false };
  }

  // 2. If the legacy built-in owner explicitly rotated their password prior to user migration
  if (
    db.owner &&
    db.owner.rotatedByOwner === true &&
    db.owner.username.toLowerCase() === CONFIGURED_OWNER_HASH.username.toLowerCase()
  ) {
    if (verifyAgainstCredential(cleanUser, passwordInput, db.owner)) {
      return {
        ok: true,
        username: db.owner.username,
        displayName: CONFIGURED_OWNER_HASH.displayName,
      };
    }
    return { ok: false };
  }

  // 3. Verify against the configured default single-owner salted scrypt hash
  if (verifyAgainstCredential(cleanUser, passwordInput, CONFIGURED_OWNER_HASH)) {
    return {
      ok: true,
      username: CONFIGURED_OWNER_HASH.username,
      displayName: CONFIGURED_OWNER_HASH.displayName,
    };
  }

  // 4. Also accept environment-configured credentials if explicitly set in Secrets
  const envCred = getEnvCredentials();
  if (envCred && verifyAgainstCredential(cleanUser, passwordInput, envCred)) {
    return { ok: true, username: envCred.username, displayName: envCred.username };
  }

  return { ok: false };
}

export function getRecoveryOptionsForUsername(usernameInput: string): {
  found: boolean;
  hasSecurityQuestion: boolean;
  recoveryQuestion?: string;
  hasRecoveryCode: boolean;
} {
  const clean = usernameInput.trim();
  if (!clean) {
    return { found: false, hasSecurityQuestion: false, hasRecoveryCode: false };
  }
  const db = readDb();
  const user = findUserAccount(db.users, clean);
  if (!user) {
    return { found: false, hasSecurityQuestion: false, hasRecoveryCode: false };
  }
  return {
    found: true,
    hasSecurityQuestion: Boolean(user.recoveryQuestion && user.recoveryAnswerHash),
    recoveryQuestion: user.recoveryQuestion,
    hasRecoveryCode: Boolean(user.recoveryCodeHash),
  };
}

export function resetUserPassword(params: {
  username: unknown;
  method: unknown;
  recoveryAnswer?: unknown;
  recoveryCode?: unknown;
  newPassword: unknown;
}): { ok: boolean; status?: number; error?: string; username?: string; displayName?: string } {
  const cleanUser = typeof params.username === 'string' ? params.username.trim() : '';
  if (!cleanUser) {
    return { ok: false, status: 400, error: 'Enter your username to reset your password.' };
  }
  const passCheck = validatePasswordInput(params.newPassword);
  if (!passCheck.ok) {
    return { ok: false, status: 400, error: passCheck.error };
  }

  const method = params.method === 'code' ? 'code' : 'question';
  const db = readDb();
  const user = findUserAccount(db.users, cleanUser);
  if (!user) {
    return {
      ok: false,
      status: 400,
      error: 'Unable to verify recovery details for this username. Double-check your username or create a new account.',
    };
  }

  let verified = false;
  if (method === 'question') {
    const answerRaw = typeof params.recoveryAnswer === 'string' ? params.recoveryAnswer : '';
    if (!user.recoveryAnswerSalt || !user.recoveryAnswerHash) {
      return {
        ok: false,
        status: 400,
        error: 'This account does not have a security question configured. Try using your Recovery Code instead.',
      };
    }
    verified = verifyPasswordScrypt(
      normalizeRecoveryAnswer(answerRaw),
      user.recoveryAnswerSalt,
      user.recoveryAnswerHash
    );
  } else {
    const codeRaw = typeof params.recoveryCode === 'string' ? params.recoveryCode : '';
    if (!user.recoveryCodeSalt || !user.recoveryCodeHash) {
      return {
        ok: false,
        status: 400,
        error: 'This account does not have a recovery code configured. Try using your Security Question instead.',
      };
    }
    verified = verifyPasswordScrypt(
      normalizeRecoveryCode(codeRaw),
      user.recoveryCodeSalt,
      user.recoveryCodeHash
    );
  }

  if (!verified) {
    return {
      ok: false,
      status: 401,
      error:
        method === 'question'
          ? 'The security answer did not match. Please try again or use your Recovery Code.'
          : 'The recovery code did not match. Please check the code and try again.',
    };
  }

  const nowIso = new Date().toISOString();
  const newSalt = crypto.randomBytes(16).toString('hex');
  const newHash = hashPasswordScrypt(passCheck.value, newSalt);
  user.salt = newSalt;
  user.passwordHash = newHash;
  user.updatedAt = nowIso;

  // Revoke all previous sessions for this user (both active list and durable revocation table)
  const userLower = user.username.toLowerCase();
  if (!Array.isArray(db.revokedSessions)) db.revokedSessions = [];
  for (const s of db.sessions) {
    if (s.username.toLowerCase() === userLower) {
      revokedSignedTokens.set(s.tokenHash, s.expiresAt);
      db.revokedSessions.push({ tokenHash: s.tokenHash, expiresAt: s.expiresAt });
    }
  }
  db.sessions = db.sessions.filter((s) => s.username.toLowerCase() !== userLower);
  writeDb(db);

  return {
    ok: true,
    username: user.username,
    displayName: user.displayName,
  };
}

function getOrMaterializeActiveCredential(
  db: ReturnType<typeof readDb>,
  username: string
): {
  userInList?: StoredUserAccount;
  username: string;
  displayName: string;
  salt: string;
  passwordHash: string;
} | null {
  const existing = findUserAccount(db.users, username);
  if (existing) {
    return {
      userInList: existing,
      username: existing.username,
      displayName: existing.displayName,
      salt: existing.salt,
      passwordHash: existing.passwordHash,
    };
  }
  if (username.toLowerCase() === CONFIGURED_OWNER_HASH.username.toLowerCase()) {
    const active =
      db.owner &&
      db.owner.rotatedByOwner === true &&
      db.owner.username.toLowerCase() === CONFIGURED_OWNER_HASH.username.toLowerCase()
        ? db.owner
        : CONFIGURED_OWNER_HASH;
    return {
      username: CONFIGURED_OWNER_HASH.username,
      displayName: CONFIGURED_OWNER_HASH.displayName,
      salt: active.salt,
      passwordHash: active.passwordHash,
    };
  }
  return null;
}

export function changeUserPassword(
  username: string,
  currentPassword: string,
  newPassword: string
): { ok: boolean; status?: number; error?: string } {
  const passCheck = validatePasswordInput(newPassword);
  if (!passCheck.ok) {
    return { ok: false, status: 400, error: passCheck.error };
  }

  const db = readDb();
  const active = getOrMaterializeActiveCredential(db, username);
  if (!active) {
    return { ok: false, status: 400, error: 'Account credentials cannot be changed for this login.' };
  }

  if (!verifyAgainstCredential(active.username, currentPassword, active)) {
    return { ok: false, status: 401, error: 'Current password is incorrect.' };
  }

  const nowIso = new Date().toISOString();
  const newSalt = crypto.randomBytes(16).toString('hex');
  const newHash = hashPasswordScrypt(passCheck.value, newSalt);

  if (active.userInList) {
    active.userInList.salt = newSalt;
    active.userInList.passwordHash = newHash;
    active.userInList.updatedAt = nowIso;
  } else {
    db.users.push({
      id: `usr-${crypto.randomBytes(8).toString('hex')}`,
      username: active.username,
      displayName: active.displayName,
      salt: newSalt,
      passwordHash: newHash,
      createdAt: db.owner?.createdAt ?? nowIso,
      updatedAt: nowIso,
    });
  }

  const userLower = active.username.toLowerCase();
  if (!Array.isArray(db.revokedSessions)) db.revokedSessions = [];
  for (const s of db.sessions) {
    if (s.username.toLowerCase() === userLower) {
      revokedSignedTokens.set(s.tokenHash, s.expiresAt);
      db.revokedSessions.push({ tokenHash: s.tokenHash, expiresAt: s.expiresAt });
    }
  }
  db.sessions = db.sessions.filter((s) => s.username.toLowerCase() !== userLower);
  writeDb(db);
  return { ok: true };
}

export function updateUserRecoverySettings(
  username: string,
  params: {
    currentPassword: unknown;
    recoveryQuestion?: unknown;
    recoveryAnswer?: unknown;
    regenerateRecoveryCode?: unknown;
  }
): {
  ok: boolean;
  status?: number;
  error?: string;
  recoveryCode?: string;
  recoveryQuestion?: string;
} {
  const currentPassword = typeof params.currentPassword === 'string' ? params.currentPassword : '';
  if (!currentPassword) {
    return { ok: false, status: 400, error: 'Enter your current password to update recovery settings.' };
  }

  const db = readDb();
  const active = getOrMaterializeActiveCredential(db, username);
  if (!active) {
    return { ok: false, status: 400, error: 'Recovery settings are unavailable for this login.' };
  }

  if (!verifyAgainstCredential(active.username, currentPassword, active)) {
    return { ok: false, status: 401, error: 'Current password is incorrect.' };
  }

  const recoveryQuestion =
    typeof params.recoveryQuestion === 'string' ? params.recoveryQuestion.trim().slice(0, 160) : '';
  const recoveryAnswerRaw =
    typeof params.recoveryAnswer === 'string' ? params.recoveryAnswer.trim().slice(0, 120) : '';
  const shouldRegenerateCode = Boolean(params.regenerateRecoveryCode);

  if (!recoveryQuestion && !recoveryAnswerRaw && !shouldRegenerateCode) {
    return {
      ok: false,
      status: 400,
      error: 'Provide a security question and answer, or choose to generate a new recovery code.',
    };
  }
  if ((recoveryQuestion && recoveryAnswerRaw.length < 2) || (recoveryAnswerRaw && recoveryQuestion.length < 5)) {
    return {
      ok: false,
      status: 400,
      error: 'Enter both a security question (5+ chars) and an answer (2+ chars).',
    };
  }

  const nowIso = new Date().toISOString();
  let user = active.userInList;
  if (!user) {
    user = {
      id: `usr-${crypto.randomBytes(8).toString('hex')}`,
      username: active.username,
      displayName: active.displayName,
      salt: active.salt,
      passwordHash: active.passwordHash,
      createdAt: db.owner?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };
    db.users.push(user);
  }

  if (recoveryQuestion && recoveryAnswerRaw) {
    const answerSalt = crypto.randomBytes(16).toString('hex');
    user.recoveryQuestion = recoveryQuestion;
    user.recoveryAnswerSalt = answerSalt;
    user.recoveryAnswerHash = hashPasswordScrypt(normalizeRecoveryAnswer(recoveryAnswerRaw), answerSalt);
  }

  let newRecoveryCode: string | undefined;
  if (shouldRegenerateCode || !user.recoveryCodeHash) {
    newRecoveryCode = generateRecoveryCode();
    const codeSalt = crypto.randomBytes(16).toString('hex');
    user.recoveryCodeSalt = codeSalt;
    user.recoveryCodeHash = hashPasswordScrypt(normalizeRecoveryCode(newRecoveryCode), codeSalt);
  }

  user.updatedAt = nowIso;
  // Ensure user's workspace slot exists
  getUserWorkspaceSlot(db, user.username, user.displayName);
  writeDb(db);

  return {
    ok: true,
    recoveryCode: newRecoveryCode,
    recoveryQuestion: user.recoveryQuestion,
  };
}

export function createSession(username: string): string {
  const db = readDb();
  pruneExpiredSessions(db);
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const token = signSessionToken(username, expiresAt);
  const tokenHash = sha256Hex(token);
  db.sessions.push({
    tokenHash,
    username,
    expiresAt,
  });

  // Cap concurrent sessions per user
  const userLower = username.toLowerCase();
  const userSessions = db.sessions.filter((s) => s.username.toLowerCase() === userLower);
  if (userSessions.length > MAX_CONCURRENT_SESSIONS_PER_USER) {
    const toDrop = new Set(
      userSessions
        .slice(0, userSessions.length - MAX_CONCURRENT_SESSIONS_PER_USER)
        .map((s) => s.tokenHash)
    );
    db.sessions = db.sessions.filter((s) => !toDrop.has(s.tokenHash));
  }
  writeDb(db);
  return token;
}

export function revokeSession(token: string | null): void {
  if (!token) return;
  const db = readDb();
  const targetHash = sha256Hex(token);
  const verified = verifySignedSessionToken(token);
  const revokeUntil = Math.max(Date.now() + SESSION_TTL_MS, verified?.expiresAt ?? 0);
  pruneRevokedSignedTokens();
  revokedSignedTokens.set(targetHash, revokeUntil);
  if (!Array.isArray(db.revokedSessions)) db.revokedSessions = [];
  if (!db.revokedSessions.some((r) => r.tokenHash === targetHash)) {
    db.revokedSessions.push({ tokenHash: targetHash, expiresAt: revokeUntil });
  }
  db.sessions = db.sessions.filter((s) => s.tokenHash !== targetHash);
  writeDb(db);
}

export function revokeAllSessions(username?: string): void {
  const db = readDb();
  if (!Array.isArray(db.revokedSessions)) db.revokedSessions = [];
  if (username) {
    const target = username.toLowerCase();
    for (const s of db.sessions) {
      if (s.username.toLowerCase() === target) {
        revokedSignedTokens.set(s.tokenHash, s.expiresAt);
        db.revokedSessions.push({ tokenHash: s.tokenHash, expiresAt: s.expiresAt });
      }
    }
    db.sessions = db.sessions.filter((s) => s.username.toLowerCase() !== target);
  } else {
    for (const s of db.sessions) {
      revokedSignedTokens.set(s.tokenHash, s.expiresAt);
      db.revokedSessions.push({ tokenHash: s.tokenHash, expiresAt: s.expiresAt });
    }
    db.sessions = [];
  }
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
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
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
  // Intentionally omit Max-Age and Expires so the browser stores a session-only cookie:
  // it persists across page refreshes, tab reloads, and in-session navigation,
  // and is automatically discarded when the browser session is closed.
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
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
  const parts = [
    `${SESSION_COOKIE}=`,
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function getAuthenticatedSession(
  req: Request
): { username: string; token: string; expiresAt: number } | null {
  const token = extractSessionToken(req);
  if (!token) return null;
  const tokenHash = sha256Hex(token);
  pruneRevokedSignedTokens();
  if (revokedSignedTokens.has(tokenHash)) {
    return null;
  }

  const db = readDb();
  pruneExpiredSessions(db);
  const now = Date.now();
  if ((db.revokedSessions ?? []).some((r) => r.tokenHash === tokenHash && r.expiresAt > now)) {
    revokedSignedTokens.set(tokenHash, now + SESSION_TTL_MS);
    return null;
  }

  const match = db.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > now);
  if (match) {
    if (match.expiresAt - now < SESSION_SLIDING_WINDOW_MS) {
      match.expiresAt = now + SESSION_TTL_MS;
      writeDb(db);
    }
    return { username: match.username, token, expiresAt: match.expiresAt };
  }

  // Stateless HMAC-SHA256 verification for serverless cold-start instances (e.g. Vercel)
  const verified = verifySignedSessionToken(token);
  if (verified) {
    return { username: verified.username, token, expiresAt: verified.expiresAt };
  }

  return null;
}

/**
 * Slides the signed browser-session cookie forward when remaining lifetime drops below
 * SESSION_SLIDING_WINDOW_MS so long active sessions stay logged in seamlessly without
 * ever converting the cookie into a persistent cross-browser-session cookie.
 */
export function renewSessionIfNeeded(
  req: Request,
  res: Response,
  session: { username: string; token: string; expiresAt: number }
): { renewed: boolean; token: string } {
  const verified = verifySignedSessionToken(session.token);
  const tokenExp = verified?.expiresAt ?? session.expiresAt;
  if (tokenExp - Date.now() >= SESSION_SLIDING_WINDOW_MS) {
    return { renewed: false, token: session.token };
  }
  const freshToken = createSession(session.username);
  setSessionCookie(req, res, freshToken);
  return { renewed: true, token: freshToken };
}

function isSameOriginHost(req: Request): boolean {
  const origin = req.headers.origin;
  if (typeof origin !== 'string' || !origin) return true;
  if (origin === 'null') return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const candidates = new Set<string>();
    const forwardedHost = req.headers['x-forwarded-host'];
    if (typeof forwardedHost === 'string' && forwardedHost.trim()) {
      for (const h of forwardedHost.split(',')) {
        const clean = h.trim().toLowerCase();
        if (clean) candidates.add(clean);
      }
    }
    if (typeof req.headers.host === 'string' && req.headers.host.trim()) {
      candidates.add(req.headers.host.trim().toLowerCase());
    }
    if (candidates.size === 0) return true;
    return candidates.has(originHost);
  } catch {
    return false;
  }
}

export function requireCsrfHeader(req: Request, res: Response, next: NextFunction): void {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    if (req.headers['x-requested-with'] !== 'AlderApp' || !isSameOriginHost(req)) {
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

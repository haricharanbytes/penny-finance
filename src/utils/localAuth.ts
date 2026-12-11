/**
 * Browser-side Web Crypto (PBKDF2-SHA256) authentication fallback used ONLY when
 * the app is hosted on a static-only deployment where backend `/api/*` routes
 * are unavailable (e.g., HTTP 404).
 *
 * Security invariants:
 * - Plaintext passwords, recovery answers, and recovery codes are NEVER stored.
 * - Every secret uses a fresh 16-byte random salt with 100,000 PBKDF2-SHA256 iterations.
 * - Constant-time byte comparison is used for digest checks.
 */

export interface LocalUserAccount {
  id: string;
  username: string;
  displayName: string;
  salt: string;
  passwordHash: string;
  recoveryQuestion?: string;
  recoveryAnswerSalt?: string;
  recoveryAnswerHash?: string;
  recoveryCodeSalt?: string;
  recoveryCodeHash?: string;
  createdAt: string;
  updatedAt: string;
}

const ACCOUNTS_STORAGE_KEY = 'alder:local-accounts:v1';
const PBKDF2_ITERATIONS = 100_000;
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Pre-hashed default owner credential (salted PBKDF2-SHA256 digest only; no plaintext password in code)
const DEFAULT_LOCAL_OWNER = {
  username: 'charan',
  displayName: 'Charan',
  salt: 'd4831d8f638d5fabde7b6793630719e3',
  passwordHash: '55a23ce5db512b7b565cf010cc3f5bccf840e0a1c7d1ade54dc10f3bcf2a7f18',
} as const;

let memoryFallbackAccounts: LocalUserAccount[] = [];

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeHexEqual(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) return false;
  let diff = 0;
  for (let i = 0; i < aHex.length; i += 1) {
    diff |= aHex.charCodeAt(i) ^ bHex.charCodeAt(i);
  }
  return diff === 0;
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export function generateLocalRecoveryCode(): string {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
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

export async function hashSecretPbkdf2(secret: string, saltHex: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const derivedBits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: PBKDF2_ITERATIONS,
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(derivedBits));
}

async function verifySecretPbkdf2(
  secret: string,
  saltHex: string,
  expectedHex: string
): Promise<boolean> {
  try {
    const actual = await hashSecretPbkdf2(secret, saltHex);
    return constantTimeHexEqual(actual, expectedHex);
  } catch {
    return false;
  }
}

function readLocalAccounts(): LocalUserAccount[] {
  if (typeof window === 'undefined') {
    return [...memoryFallbackAccounts];
  }
  try {
    const raw = window.localStorage.getItem(ACCOUNTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LocalUserAccount =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as Partial<LocalUserAccount>).username === 'string' &&
        typeof (item as Partial<LocalUserAccount>).salt === 'string' &&
        typeof (item as Partial<LocalUserAccount>).passwordHash === 'string'
    );
  } catch {
    return [...memoryFallbackAccounts];
  }
}

function writeLocalAccounts(accounts: LocalUserAccount[]): void {
  memoryFallbackAccounts = [...accounts];
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(accounts));
  } catch {
    // Ignore storage quota issues; memory fallback keeps session operational
  }
}

export function resetLocalAccountsForTests(): void {
  memoryFallbackAccounts = [];
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(ACCOUNTS_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
}

function findAccount(accounts: LocalUserAccount[], username: string): LocalUserAccount | undefined {
  const clean = username.trim().toLowerCase();
  if (!clean) return undefined;
  return accounts.find((a) => a.username.toLowerCase() === clean);
}

async function verifyAgainstLocalCred(
  cleanUser: string,
  passwordInput: string,
  cred: { username: string; salt: string; passwordHash: string }
): Promise<boolean> {
  if (cleanUser.toLowerCase() !== cred.username.toLowerCase()) return false;
  if (await verifySecretPbkdf2(passwordInput, cred.salt, cred.passwordHash)) {
    return true;
  }
  const trimmed = passwordInput.trim();
  if (trimmed !== passwordInput && trimmed.length > 0) {
    return verifySecretPbkdf2(trimmed, cred.salt, cred.passwordHash);
  }
  return false;
}

export function getLocalAccountMetadata(username: string): {
  username: string;
  displayName: string;
  hasRecoverySetup: boolean;
  recoveryQuestion?: string;
} {
  const accounts = readLocalAccounts();
  const user = findAccount(accounts, username);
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
      username.toLowerCase() === DEFAULT_LOCAL_OWNER.username.toLowerCase()
        ? DEFAULT_LOCAL_OWNER.displayName
        : username,
    hasRecoverySetup: false,
  };
}

export async function verifyLocalLogin(
  usernameInput: string,
  passwordInput: string
): Promise<{
  ok: boolean;
  username?: string;
  displayName?: string;
  hasRecoverySetup?: boolean;
  recoveryQuestion?: string;
  error?: string;
}> {
  const cleanUser = usernameInput.trim();
  if (!cleanUser || !passwordInput) {
    return { ok: false, error: 'Invalid username or password.' };
  }

  const accounts = readLocalAccounts();
  const user = findAccount(accounts, cleanUser);
  if (user) {
    const valid = await verifyAgainstLocalCred(cleanUser, passwordInput, user);
    if (!valid) {
      return { ok: false, error: 'Invalid username or password.' };
    }
    return {
      ok: true,
      username: user.username,
      displayName: user.displayName,
      hasRecoverySetup: Boolean(user.recoveryAnswerHash || user.recoveryCodeHash),
      recoveryQuestion: user.recoveryQuestion,
    };
  }

  const validDefault = await verifyAgainstLocalCred(cleanUser, passwordInput, DEFAULT_LOCAL_OWNER);
  if (validDefault) {
    return {
      ok: true,
      username: DEFAULT_LOCAL_OWNER.username,
      displayName: DEFAULT_LOCAL_OWNER.displayName,
      hasRecoverySetup: false,
    };
  }

  return { ok: false, error: 'Invalid username or password.' };
}

export async function registerLocalAccount(params: {
  username: string;
  password: string;
  displayName?: string;
  recoveryQuestion?: string;
  recoveryAnswer?: string;
}): Promise<{
  ok: boolean;
  error?: string;
  username?: string;
  displayName?: string;
  recoveryCode?: string;
  recoveryQuestion?: string;
}> {
  const username = params.username.trim();
  if (username.length < 3 || username.length > 50 || !/^[a-zA-Z0-9._@-]+$/.test(username)) {
    return {
      ok: false,
      error: 'Username must be 3–50 characters (letters, numbers, dot, underscore, hyphen, or @).',
    };
  }
  if (params.password.length < 8 || params.password.length > 128) {
    return { ok: false, error: 'Password must be between 8 and 128 characters.' };
  }

  const displayName =
    params.displayName && params.displayName.trim().length >= 2
      ? params.displayName.trim().slice(0, 80)
      : username;
  const recoveryQuestion = params.recoveryQuestion ? params.recoveryQuestion.trim().slice(0, 160) : '';
  const recoveryAnswer = params.recoveryAnswer ? params.recoveryAnswer.trim().slice(0, 120) : '';

  if (recoveryQuestion && recoveryAnswer.length < 2) {
    return {
      ok: false,
      error: 'Please enter a recovery answer (at least 2 characters) for your chosen security question.',
    };
  }
  if (recoveryAnswer && recoveryQuestion.length < 5) {
    return {
      ok: false,
      error: 'Please choose or enter a security question (at least 5 characters).',
    };
  }

  const accounts = readLocalAccounts();
  if (
    findAccount(accounts, username) ||
    username.toLowerCase() === DEFAULT_LOCAL_OWNER.username.toLowerCase()
  ) {
    return {
      ok: false,
      error: 'That username is already registered. Sign in with it or choose a different username.',
    };
  }

  const nowIso = new Date().toISOString();
  const salt = randomHex(16);
  const passwordHash = await hashSecretPbkdf2(params.password, salt);

  const recoveryCode = generateLocalRecoveryCode();
  const recoveryCodeSalt = randomHex(16);
  const recoveryCodeHash = await hashSecretPbkdf2(
    normalizeRecoveryCode(recoveryCode),
    recoveryCodeSalt
  );

  let recoveryAnswerSalt: string | undefined;
  let recoveryAnswerHash: string | undefined;
  if (recoveryQuestion && recoveryAnswer) {
    recoveryAnswerSalt = randomHex(16);
    recoveryAnswerHash = await hashSecretPbkdf2(
      normalizeRecoveryAnswer(recoveryAnswer),
      recoveryAnswerSalt
    );
  }

  const created: LocalUserAccount = {
    id: `lusr-${randomHex(8)}`,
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

  accounts.push(created);
  writeLocalAccounts(accounts);

  return {
    ok: true,
    username: created.username,
    displayName: created.displayName,
    recoveryCode,
    recoveryQuestion: created.recoveryQuestion,
  };
}

export function getLocalRecoveryOptions(usernameInput: string): {
  ok: true;
  found: boolean;
  hasSecurityQuestion: boolean;
  recoveryQuestion?: string;
  hasRecoveryCode: boolean;
} {
  const accounts = readLocalAccounts();
  const user = findAccount(accounts, usernameInput);
  if (!user) {
    return {
      ok: true,
      found: false,
      hasSecurityQuestion: false,
      hasRecoveryCode: false,
    };
  }
  return {
    ok: true,
    found: true,
    hasSecurityQuestion: Boolean(user.recoveryQuestion && user.recoveryAnswerHash),
    recoveryQuestion: user.recoveryQuestion,
    hasRecoveryCode: Boolean(user.recoveryCodeHash),
  };
}

export async function resetLocalPassword(params: {
  username: string;
  method: 'question' | 'code';
  recoveryAnswer?: string;
  recoveryCode?: string;
  newPassword: string;
}): Promise<{
  ok: boolean;
  error?: string;
  username?: string;
  displayName?: string;
  hasRecoverySetup?: boolean;
  recoveryQuestion?: string;
}> {
  if (params.newPassword.length < 8 || params.newPassword.length > 128) {
    return { ok: false, error: 'Password must be between 8 and 128 characters.' };
  }

  const accounts = readLocalAccounts();
  const user = findAccount(accounts, params.username);
  if (!user) {
    return {
      ok: false,
      error:
        'Unable to verify recovery details for this username. Double-check your username or create a new account.',
    };
  }

  let verified = false;
  if (params.method === 'question') {
    if (!user.recoveryAnswerSalt || !user.recoveryAnswerHash) {
      return {
        ok: false,
        error:
          'This account does not have a security question configured. Try using your Recovery Code instead.',
      };
    }
    verified = await verifySecretPbkdf2(
      normalizeRecoveryAnswer(params.recoveryAnswer ?? ''),
      user.recoveryAnswerSalt,
      user.recoveryAnswerHash
    );
  } else {
    if (!user.recoveryCodeSalt || !user.recoveryCodeHash) {
      return {
        ok: false,
        error:
          'This account does not have a recovery code configured. Try using your Security Question instead.',
      };
    }
    verified = await verifySecretPbkdf2(
      normalizeRecoveryCode(params.recoveryCode ?? ''),
      user.recoveryCodeSalt,
      user.recoveryCodeHash
    );
  }

  if (!verified) {
    return {
      ok: false,
      error:
        params.method === 'question'
          ? 'The security answer did not match. Please try again or use your Recovery Code.'
          : 'The recovery code did not match. Please check the code and try again.',
    };
  }

  const newSalt = randomHex(16);
  user.salt = newSalt;
  user.passwordHash = await hashSecretPbkdf2(params.newPassword, newSalt);
  user.updatedAt = new Date().toISOString();
  writeLocalAccounts(accounts);

  return {
    ok: true,
    username: user.username,
    displayName: user.displayName,
    hasRecoverySetup: Boolean(user.recoveryAnswerHash || user.recoveryCodeHash),
    recoveryQuestion: user.recoveryQuestion,
  };
}

export async function changeLocalPassword(
  username: string,
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean; error?: string }> {
  if (newPassword.length < 8 || newPassword.length > 128) {
    return { ok: false, error: 'Password must be between 8 and 128 characters.' };
  }

  const accounts = readLocalAccounts();
  let user = findAccount(accounts, username);
  const cred = user
    ? user
    : username.toLowerCase() === DEFAULT_LOCAL_OWNER.username.toLowerCase()
    ? DEFAULT_LOCAL_OWNER
    : null;

  if (!cred) {
    return { ok: false, error: 'Unable to locate account credentials.' };
  }

  const valid = await verifyAgainstLocalCred(cred.username, currentPassword, cred);
  if (!valid) {
    return { ok: false, error: 'Current password is incorrect.' };
  }

  const nowIso = new Date().toISOString();
  const newSalt = randomHex(16);
  const newHash = await hashSecretPbkdf2(newPassword, newSalt);

  if (user) {
    user.salt = newSalt;
    user.passwordHash = newHash;
    user.updatedAt = nowIso;
  } else {
    user = {
      id: `lusr-${randomHex(8)}`,
      username: DEFAULT_LOCAL_OWNER.username,
      displayName: DEFAULT_LOCAL_OWNER.displayName,
      salt: newSalt,
      passwordHash: newHash,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    accounts.push(user);
  }
  writeLocalAccounts(accounts);
  return { ok: true };
}

export async function updateLocalRecoverySettings(
  username: string,
  params: {
    currentPassword: string;
    recoveryQuestion?: string;
    recoveryAnswer?: string;
    regenerateRecoveryCode?: boolean;
  }
): Promise<{
  ok: boolean;
  error?: string;
  recoveryCode?: string;
  recoveryQuestion?: string;
}> {
  if (!params.currentPassword) {
    return { ok: false, error: 'Enter your current password to update recovery settings.' };
  }

  const accounts = readLocalAccounts();
  let user = findAccount(accounts, username);
  const cred = user
    ? user
    : username.toLowerCase() === DEFAULT_LOCAL_OWNER.username.toLowerCase()
    ? DEFAULT_LOCAL_OWNER
    : null;

  if (!cred) {
    return { ok: false, error: 'Unable to locate account credentials.' };
  }

  const valid = await verifyAgainstLocalCred(cred.username, params.currentPassword, cred);
  if (!valid) {
    return { ok: false, error: 'Current password is incorrect.' };
  }

  const recoveryQuestion = params.recoveryQuestion ? params.recoveryQuestion.trim().slice(0, 160) : '';
  const recoveryAnswer = params.recoveryAnswer ? params.recoveryAnswer.trim().slice(0, 120) : '';
  const shouldRegenerate = Boolean(params.regenerateRecoveryCode);

  if (!recoveryQuestion && !recoveryAnswer && !shouldRegenerate) {
    return {
      ok: false,
      error: 'Provide a security question and answer, or choose to generate a new recovery code.',
    };
  }
  if ((recoveryQuestion && recoveryAnswer.length < 2) || (recoveryAnswer && recoveryQuestion.length < 5)) {
    return {
      ok: false,
      error: 'Enter both a security question (5+ chars) and an answer (2+ chars).',
    };
  }

  const nowIso = new Date().toISOString();
  if (!user) {
    user = {
      id: `lusr-${randomHex(8)}`,
      username: DEFAULT_LOCAL_OWNER.username,
      displayName: DEFAULT_LOCAL_OWNER.displayName,
      salt: DEFAULT_LOCAL_OWNER.salt,
      passwordHash: DEFAULT_LOCAL_OWNER.passwordHash,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    accounts.push(user);
  }

  if (recoveryQuestion && recoveryAnswer) {
    const answerSalt = randomHex(16);
    user.recoveryQuestion = recoveryQuestion;
    user.recoveryAnswerSalt = answerSalt;
    user.recoveryAnswerHash = await hashSecretPbkdf2(
      normalizeRecoveryAnswer(recoveryAnswer),
      answerSalt
    );
  }

  let newCode: string | undefined;
  if (shouldRegenerate || !user.recoveryCodeHash) {
    newCode = generateLocalRecoveryCode();
    const codeSalt = randomHex(16);
    user.recoveryCodeSalt = codeSalt;
    user.recoveryCodeHash = await hashSecretPbkdf2(normalizeRecoveryCode(newCode), codeSalt);
  }

  user.updatedAt = nowIso;
  writeLocalAccounts(accounts);

  return {
    ok: true,
    recoveryCode: newCode,
    recoveryQuestion: user.recoveryQuestion,
  };
}

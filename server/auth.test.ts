import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  changeUserPassword,
  clearSessionCookie,
  createSession,
  extractSessionToken,
  getAuthenticatedSession,
  getRecoveryOptionsForUsername,
  registerUserAccount,
  renewSessionIfNeeded,
  requireAuth,
  requireCsrfHeader,
  resetEphemeralSigningKeyForTests,
  resetUserPassword,
  revokeSession,
  setSessionCookie,
  updateUserRecoverySettings,
  verifyOwnerLogin,
} from './auth.ts';
import {
  getUserWorkspaceSlot,
  readDb,
  resetDbCacheForTests,
  runWorkspaceTransaction,
} from './store.ts';
import { applyWorkspaceMutation } from './workspaceEngine.ts';

function withIsolatedDb(fn: () => void): void {
  const prevDir = process.env.ALDER_DATA_DIR;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alder-auth-unit-'));
  process.env.ALDER_DATA_DIR = tmpDir;
  resetDbCacheForTests();
  try {
    fn();
  } finally {
    if (prevDir === undefined) {
      delete process.env.ALDER_DATA_DIR;
    } else {
      process.env.ALDER_DATA_DIR = prevDir;
    }
    resetDbCacheForTests();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

test('registers a new account with salted scrypt hash, prevents duplicates, and signs in reliably', () => {
  withIsolatedDb(() => {
    const reg = registerUserAccount({
      username: 'Priya.K',
      password: 'MyStrongPassword#9',
      displayName: 'Priya',
      recoveryQuestion: 'What city were you born in?',
      recoveryAnswer: 'Bengaluru',
    });

    assert.equal(reg.ok, true);
    assert.equal(reg.username, 'Priya.K');
    assert.ok(reg.recoveryCode && reg.recoveryCode.startsWith('ALDER-'));

    // Plaintext password & answer must never appear in persisted DB JSON
    const rawDisk = fs.readFileSync(
      path.join(process.env.ALDER_DATA_DIR!, 'alder-ledger.json'),
      'utf8'
    );
    assert.equal(rawDisk.includes('MyStrongPassword#9'), false);
    assert.equal(rawDisk.includes('Bengaluru'), false);
    assert.equal(rawDisk.includes(reg.recoveryCode!), false);

    // Duplicate registration (case-insensitive) is rejected with 409
    const dup = registerUserAccount({
      username: 'priya.k',
      password: 'AnotherPassword#9',
    });
    assert.equal(dup.ok, false);
    assert.equal(dup.status, 409);

    // Login succeeds case-insensitively on username and tolerates accidental pasted trailing whitespace
    const okLogin = verifyOwnerLogin('priya.k ', 'MyStrongPassword#9 ');
    assert.equal(okLogin.ok, true);
    assert.equal(okLogin.username, 'Priya.K');

    // Wrong password fails
    const badLogin = verifyOwnerLogin('priya.k', 'WrongPassword#9');
    assert.equal(badLogin.ok, false);
  });
});

test('supports password reset via security question and via recovery code', () => {
  withIsolatedDb(() => {
    const reg = registerUserAccount({
      username: 'arjun_dev',
      password: 'InitialPassword#1',
      recoveryQuestion: 'What was the name of your first school?',
      recoveryAnswer: 'St Joseph High',
    });
    assert.equal(reg.ok, true);
    const recoveryCode = reg.recoveryCode!;

    const opts = getRecoveryOptionsForUsername('ARJUN_DEV');
    assert.equal(opts.found, true);
    assert.equal(opts.hasSecurityQuestion, true);
    assert.equal(opts.recoveryQuestion, 'What was the name of your first school?');
    assert.equal(opts.hasRecoveryCode, true);

    // Wrong answer rejected
    const badReset = resetUserPassword({
      username: 'arjun_dev',
      method: 'question',
      recoveryAnswer: 'Wrong School',
      newPassword: 'ResetPassword#2',
    });
    assert.equal(badReset.ok, false);
    assert.equal(badReset.status, 401);

    // Correct answer (case-insensitive, extra spaces normalized) succeeds
    const goodReset1 = resetUserPassword({
      username: 'arjun_dev',
      method: 'question',
      recoveryAnswer: '  st   joseph high ',
      newPassword: 'ResetPassword#2',
    });
    assert.equal(goodReset1.ok, true);
    assert.equal(verifyOwnerLogin('arjun_dev', 'InitialPassword#1').ok, false);
    assert.equal(verifyOwnerLogin('arjun_dev', 'ResetPassword#2').ok, true);

    // Reset via recovery code (with lowercase/no dashes) also succeeds
    const goodReset2 = resetUserPassword({
      username: 'arjun_dev',
      method: 'code',
      recoveryCode: recoveryCode.toLowerCase().replace(/-/g, ''),
      newPassword: 'ResetPassword#3',
    });
    assert.equal(goodReset2.ok, true);
    assert.equal(verifyOwnerLogin('arjun_dev', 'ResetPassword#3').ok, true);
  });
});

test('supports password change and recovery setup for existing account and isolates per-user workspaces', () => {
  withIsolatedDb(() => {
    // Register two separate users
    assert.equal(
      registerUserAccount({
        username: 'user_alpha',
        password: 'AlphaPassword#1',
        displayName: 'Alpha',
      }).ok,
      true
    );
    assert.equal(
      registerUserAccount({
        username: 'user_beta',
        password: 'BetaPassword#1',
        displayName: 'Beta',
      }).ok,
      true
    );

    // Change password for user_alpha
    assert.equal(changeUserPassword('user_alpha', 'AlphaPassword#1', 'AlphaPassword#2').ok, true);
    assert.equal(verifyOwnerLogin('user_alpha', 'AlphaPassword#1').ok, false);
    assert.equal(verifyOwnerLogin('user_alpha', 'AlphaPassword#2').ok, true);

    // Update recovery settings for user_alpha
    const recUpdate = updateUserRecoverySettings('user_alpha', {
      currentPassword: 'AlphaPassword#2',
      recoveryQuestion: 'What is your favorite book?',
      recoveryAnswer: 'Wings of Fire',
      regenerateRecoveryCode: true,
    });
    assert.equal(recUpdate.ok, true);
    assert.ok(recUpdate.recoveryCode?.startsWith('ALDER-'));

    // Mutate user_alpha's workspace and confirm user_beta's workspace remains untouched
    runWorkspaceTransaction(
      (draft) =>
        applyWorkspaceMutation(draft, 'add_transaction', {
          id: 'tx-alpha-1',
          type: 'expense',
          title: 'Alpha lunch',
          amount: 1250,
          categoryId: 'cat-food',
          date: '2026-12-10',
          paymentMethod: 'UPI',
          createdAt: '2026-12-10T10:00:00.000Z',
        }),
      { username: 'user_alpha' }
    );

    const db = readDb();
    const alphaSlot = getUserWorkspaceSlot(db, 'user_alpha');
    const betaSlot = getUserWorkspaceSlot(db, 'user_beta');
    assert.equal(alphaSlot.workspace.transactions.length, 1);
    assert.equal(betaSlot.workspace.transactions.length, 0);
  });
});

test('extractSessionToken tolerates malformed third-party cookies and requireCsrfHeader enforces same-origin host', () => {
  const validToken = 'a'.repeat(48);
  const reqWithBadCookie = {
    headers: {
      cookie: `broken=%E0%A4%A; alder_sid=${validToken}`,
    },
  } as Parameters<typeof extractSessionToken>[0];
  assert.equal(extractSessionToken(reqWithBadCookie), validToken);

  const runCsrf = (headers: Record<string, string>) => {
    let statusCode = 200;
    let body: unknown = null;
    let calledNext = false;
    const req = { method: 'POST', headers } as Parameters<typeof requireCsrfHeader>[0];
    const res = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: unknown) {
        body = payload;
        return this;
      },
    } as unknown as Parameters<typeof requireCsrfHeader>[1];
    requireCsrfHeader(req, res, () => {
      calledNext = true;
    });
    return { statusCode, body, calledNext };
  };

  assert.equal(
    runCsrf({
      host: 'alder.example',
      origin: 'https://alder.example',
      'x-requested-with': 'AlderApp',
    }).calledNext,
    true
  );

  const crossOrigin = runCsrf({
    host: 'alder.example',
    origin: 'https://evil.example',
    'x-requested-with': 'AlderApp',
  });
  assert.equal(crossOrigin.calledNext, false);
  assert.equal(crossOrigin.statusCode, 403);

  const nullOrigin = runCsrf({
    host: 'alder.example',
    origin: 'null',
    'x-requested-with': 'AlderApp',
  });
  assert.equal(nullOrigin.calledNext, false);
  assert.equal(nullOrigin.statusCode, 403);

  const missingHeader = runCsrf({
    host: 'alder.example',
    origin: 'https://alder.example',
  });
  assert.equal(missingHeader.calledNext, false);
  assert.equal(missingHeader.statusCode, 403);

  const vercelCustomDomain = runCsrf({
    host: 'alder.customdomain.com',
    'x-forwarded-host': 'alder-app.vercel.app',
    origin: 'https://alder.customdomain.com',
    'x-requested-with': 'AlderApp',
  });
  assert.equal(vercelCustomDomain.calledNext, true);
});

test('signed session tokens remain valid across serverless cold starts, reject tampering, and honor revocation', () => {
  const prevSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = 'test-serverless-hmac-signing-secret-key';
  try {
    let issuedToken = '';
    withIsolatedDb(() => {
      issuedToken = createSession('charan');
      assert.ok(issuedToken.startsWith('v1.'));
    });

    // Simulate a completely separate serverless container with an empty /tmp database
    withIsolatedDb(() => {
      const req = {
        headers: {
          authorization: `Bearer ${issuedToken}`,
        },
      } as Parameters<typeof getAuthenticatedSession>[0];

      const session = getAuthenticatedSession(req);
      assert.ok(session);
      assert.equal(session?.username, 'charan');

      // Tampering with signature must fail
      const tamperedReq = {
        headers: {
          authorization: `Bearer ${issuedToken.slice(0, -4)}AAAA`,
        },
      } as Parameters<typeof getAuthenticatedSession>[0];
      assert.equal(getAuthenticatedSession(tamperedReq), null);

      // Revoking the session invalidates it immediately and persists revocation to DB
      revokeSession(issuedToken);
      assert.equal(getAuthenticatedSession(req), null);
      const dbAfterRevoke = readDb();
      assert.ok(
        (dbAfterRevoke.revokedSessions ?? []).length >= 1,
        'Revoked session hash must be persisted in database state'
      );
    });
  } finally {
    if (prevSecret === undefined) {
      delete process.env.SESSION_SECRET;
    } else {
      process.env.SESSION_SECRET = prevSecret;
    }
  }
});

test('setSessionCookie emits browser-session HttpOnly cookies without Max-Age/Expires and clearSessionCookie clears them', () => {
  const captureSetCookie = (fn: (res: Parameters<typeof setSessionCookie>[1]) => void): string => {
    let headerValue = '';
    const res = {
      setHeader(name: string, value: string) {
        if (name.toLowerCase() === 'set-cookie') headerValue = value;
      },
    } as unknown as Parameters<typeof setSessionCookie>[1];
    fn(res);
    return headerValue;
  };

  const httpsReq = {
    secure: true,
    headers: { 'x-forwarded-proto': 'https' },
  } as unknown as Parameters<typeof setSessionCookie>[0];
  const httpsCookie = captureSetCookie((res) => setSessionCookie(httpsReq, res, 'tok-abc-123'));
  assert.ok(httpsCookie.includes('alder_sid=tok-abc-123'));
  assert.ok(httpsCookie.includes('HttpOnly'));
  assert.ok(httpsCookie.includes('Secure'));
  assert.ok(httpsCookie.includes('SameSite=None'));
  assert.ok(httpsCookie.includes('Partitioned'));
  assert.equal(httpsCookie.includes('Max-Age='), false, 'Session cookie must omit Max-Age');
  assert.equal(httpsCookie.includes('Expires='), false, 'Session cookie must omit Expires');

  const httpReq = {
    secure: false,
    headers: {},
  } as unknown as Parameters<typeof setSessionCookie>[0];
  const httpCookie = captureSetCookie((res) => setSessionCookie(httpReq, res, 'tok-local-456'));
  assert.ok(httpCookie.includes('alder_sid=tok-local-456'));
  assert.ok(httpCookie.includes('HttpOnly'));
  assert.ok(httpCookie.includes('SameSite=Lax'));
  assert.equal(httpCookie.includes('Max-Age='), false);
  assert.equal(httpCookie.includes('Expires='), false);

  const clearedHttps = captureSetCookie((res) => clearSessionCookie(httpsReq, res));
  assert.ok(clearedHttps.includes('alder_sid='));
  assert.ok(clearedHttps.includes('Max-Age=0'));
  assert.ok(clearedHttps.includes('Expires=Thu, 01 Jan 1970 00:00:00 GMT'));
  assert.ok(clearedHttps.includes('HttpOnly'));
  assert.ok(clearedHttps.includes('Secure'));
});

test('requireAuth blocks unauthenticated requests with 401 and authenticates valid session cookies', () => {
  withIsolatedDb(() => {
    const token = createSession('charan');

    // Unauthenticated request -> 401
    let statusCode = 200;
    let nextCalled = false;
    const unauthReq = { headers: {} } as Parameters<typeof requireAuth>[0];
    const mockRes = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json() {
        return this;
      },
    } as unknown as Parameters<typeof requireAuth>[1];

    requireAuth(unauthReq, mockRes, () => {
      nextCalled = true;
    });
    assert.equal(statusCode, 401);
    assert.equal(nextCalled, false);

    // Cookie-authenticated request -> passes and populates authUser
    statusCode = 200;
    nextCalled = false;
    const authReq = {
      headers: { cookie: `alder_sid=${encodeURIComponent(token)}` },
    } as Parameters<typeof requireAuth>[0] & { authUser?: string };
    requireAuth(authReq, mockRes, () => {
      nextCalled = true;
    });
    assert.equal(statusCode, 200);
    assert.equal(nextCalled, true);
    assert.equal(authReq.authUser, 'charan');
  });
});

test('session signing key persists across restarts and stays identical across serverless containers with KV token', () => {
  const prevSecret = process.env.SESSION_SECRET;
  const prevUpstash = process.env.UPSTASH_REDIS_REST_TOKEN;
  const prevKv = process.env.KV_REST_API_TOKEN;
  const prevOwnerPw = process.env.OWNER_PASSWORD;

  try {
    delete process.env.SESSION_SECRET;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.KV_REST_API_TOKEN;
    delete process.env.OWNER_PASSWORD;

    // 1. Persisted random DB signing key survives full server process restart
    withIsolatedDb(() => {
      resetEphemeralSigningKeyForTests();
      const token = createSession('charan');
      const dbBefore = readDb();
      assert.ok(dbBefore.sessionSigningKey && dbBefore.sessionSigningKey.length === 64);

      // Simulate full process restart (clear in-memory DB cache + ephemeral key)
      resetDbCacheForTests();
      resetEphemeralSigningKeyForTests();

      const req = {
        headers: { cookie: `alder_sid=${encodeURIComponent(token)}` },
      } as Parameters<typeof getAuthenticatedSession>[0];
      const session = getAuthenticatedSession(req);
      assert.ok(session);
      assert.equal(session?.username, 'charan');
    });

    // 2. Shared UPSTASH_REDIS_REST_TOKEN derives identical signing key across isolated serverless containers
    process.env.UPSTASH_REDIS_REST_TOKEN = 'test-shared-upstash-secret-token-xyz';
    let serverlessToken = '';
    withIsolatedDb(() => {
      resetEphemeralSigningKeyForTests();
      serverlessToken = createSession('charan');
    });
    withIsolatedDb(() => {
      resetEphemeralSigningKeyForTests();
      const req = {
        headers: { cookie: `alder_sid=${encodeURIComponent(serverlessToken)}` },
      } as Parameters<typeof getAuthenticatedSession>[0];
      const session = getAuthenticatedSession(req);
      assert.ok(session, 'Second serverless container must validate session issued by first container');
      assert.equal(session?.username, 'charan');
    });
  } finally {
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;
    if (prevUpstash === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = prevUpstash;
    if (prevKv === undefined) delete process.env.KV_REST_API_TOKEN;
    else process.env.KV_REST_API_TOKEN = prevKv;
    if (prevOwnerPw === undefined) delete process.env.OWNER_PASSWORD;
    else process.env.OWNER_PASSWORD = prevOwnerPw;
    resetEphemeralSigningKeyForTests();
  }
});

test('renewSessionIfNeeded slides aging sessions with a browser-session HttpOnly cookie without Max-Age/Expires', () => {
  withIsolatedDb(() => {
    const token = createSession('charan');
    let setCookieHeader = '';
    const req = {
      secure: true,
      headers: { 'x-forwarded-proto': 'https' },
    } as unknown as Parameters<typeof renewSessionIfNeeded>[0];
    const res = {
      setHeader(name: string, value: string) {
        if (name.toLowerCase() === 'set-cookie') setCookieHeader = value;
      },
    } as unknown as Parameters<typeof renewSessionIfNeeded>[1];

    // Brand-new token (> 20h remaining) does not need unnecessary re-issue
    const freshCheck = renewSessionIfNeeded(req, res, {
      username: 'charan',
      token,
      expiresAt: Date.now() + 23 * 60 * 60 * 1000,
    });
    assert.equal(freshCheck.renewed, false);

    // Aging session (< 20h remaining) slides forward cleanly with a browser-session cookie
    const agingCheck = renewSessionIfNeeded(req, res, {
      username: 'charan',
      token: 'legacy-session-token-placeholder',
      expiresAt: Date.now() + 5 * 60 * 60 * 1000,
    });
    assert.equal(agingCheck.renewed, true);
    assert.ok(agingCheck.token.startsWith('v1.'));
    assert.ok(setCookieHeader.includes('HttpOnly'));
    assert.ok(setCookieHeader.includes('Secure'));
    assert.equal(setCookieHeader.includes('Max-Age='), false);
    assert.equal(setCookieHeader.includes('Expires='), false);
  });
});





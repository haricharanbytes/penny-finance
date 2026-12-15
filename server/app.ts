import 'dotenv/config';
import express from 'express';
import {
  changeUserPassword,
  checkLoginRateLimit,
  clearSessionCookie,
  createSession,
  extractSessionToken,
  getAccountMetadata,
  getAuthenticatedSession,
  getRecoveryOptionsForUsername,
  hasConfiguredCredentials,
  recordLoginFailure,
  registerUserAccount,
  renewSessionIfNeeded,
  requireAuth,
  requireCsrfHeader,
  resetLoginRateLimit,
  resetUserPassword,
  revokeSession,
  setSessionCookie,
  updateUserRecoverySettings,
  verifyOwnerLogin,
} from './auth.ts';
import {
  flushDbToRemote,
  getStorageBackendInfo,
  getUserWorkspaceSlot,
  hydrateDbFromRemote,
  readDb,
  RemoteStoreError,
  runDurableWorkspaceTransaction,
  subscribeWorkspaceUpdates,
} from './store.ts';
import {
  applyWorkspaceMutation,
  WorkspaceMutationError,
  type WorkspaceMutationOp,
} from './workspaceEngine.ts';
import {
  adjustLoanBalanceTx,
  createLoanTx,
  deleteLoanPaymentTx,
  deleteLoanTx,
  LoanTransactionError,
  manualFundsCorrectionTx,
  recordLoanPaymentTx,
  updateLoanTx,
} from './loanEngine.ts';
import {
  deleteSalaryRecordTx,
  markSalaryReceivedTx,
  recordRecurringForMonthTx,
  SalaryTransactionError,
  saveSalaryConfigTx,
  upsertSalaryRecordTx,
} from './salaryEngine.ts';
import { createEmptyWorkspace } from '../src/data/seedData.ts';
import { validateWorkspaceImport } from '../src/utils/finance.ts';

export interface CreateApiAppOptions {
  /**
   * When true (default), registers the /api 404 fallback and /api error handler.
   * Keep true for both standalone Node servers and Vercel serverless functions.
   */
  includeApiFallbacks?: boolean;
}

export function createApiApp(options: CreateApiAppOptions = {}): express.Express {
  const { includeApiFallbacks = true } = options;
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const isServerless = Boolean(process.env.VERCEL);

  // Baseline security headers (omit X-Frame-Options so embedded web portals & iframe previews open cleanly)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');

    const proto = req.headers['x-forwarded-proto'];
    const isHttps =
      req.secure ||
      (typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https');
    if (isHttps) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    if (req.path.startsWith('/api')) {
      res.setHeader('Cache-Control', 'no-store');
    }

    if (isProd) {
      res.setHeader(
        'Content-Security-Policy',
        [
          "default-src 'self'",
          "script-src 'self'",
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
          "font-src 'self' https://fonts.gstatic.com data:",
          "img-src 'self' data: blob:",
          "connect-src 'self'",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
        ].join('; ')
      );
    }

    next();
  });

  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, storage: getStorageBackendInfo() });
  });

  // Pull freshest remote persistent DB state before serving any stateful /api/* request
  app.use('/api', async (req, res, next) => {
    if (req.path === '/health') {
      next();
      return;
    }
    try {
      await hydrateDbFromRemote();
      next();
    } catch (err) {
      if (err instanceof RemoteStoreError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(503).json({ error: 'Unable to reach persistent database.' });
    }
  });

  const extractClientId = (req: express.Request): string | undefined => {
    const raw = req.headers['x-alder-client-id'];
    if (typeof raw === 'string' && raw.trim().length > 0) {
      return raw.trim().slice(0, 80);
    }
    return undefined;
  };

  const extractAuthUser = (req: express.Request): string => {
    const u = (req as express.Request & { authUser?: string }).authUser;
    return typeof u === 'string' && u.trim().length > 0 ? u.trim() : 'charan';
  };

  const handleDbError = (res: express.Response, err: unknown, fallbackMsg: string) => {
    if (err instanceof RemoteStoreError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: fallbackMsg });
  };

  // ── Authentication & Account Management Routes ──────────────────────────

  app.get('/api/auth/status', async (req, res) => {
    const { configured, usesEnvCredentials } = hasConfiguredCredentials();
    const session = getAuthenticatedSession(req);
    let activeToken: string | undefined;
    if (session) {
      const renewal = renewSessionIfNeeded(req, res, session);
      activeToken = renewal.token;
      if (renewal.renewed) {
        await flushDbToRemote().catch(() => undefined);
      }
    }
    const meta = session ? getAccountMetadata(session.username) : null;
    res.json({
      authenticated: Boolean(session),
      needsSetup: !configured,
      usesEnvCredentials,
      username: meta?.username,
      displayName: meta?.displayName,
      hasRecoverySetup: meta?.hasRecoverySetup,
      recoveryQuestion: meta?.recoveryQuestion,
      token: activeToken,
      storageMode: getStorageBackendInfo().mode,
    });
  });

  // Create a new user account with salted scrypt password + recovery question & one-time recovery code
  app.post('/api/auth/register', requireCsrfHeader, async (req, res) => {
    const ip = req.ip || 'local';
    const rate = checkLoginRateLimit(ip);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many attempts. Try again in ${Math.ceil(rate.retryAfterSec / 60)} minute(s).`,
      });
      return;
    }

    try {
      const result = registerUserAccount({
        username: req.body?.username,
        password: req.body?.password,
        displayName: req.body?.displayName,
        recoveryQuestion: req.body?.recoveryQuestion,
        recoveryAnswer: req.body?.recoveryAnswer,
      });

      if (!result.ok || !result.username) {
        recordLoginFailure(ip);
        res.status(result.status ?? 400).json({ error: result.error ?? 'Unable to create account.' });
        return;
      }

      resetLoginRateLimit(ip);
      const token = createSession(result.username);
      await flushDbToRemote();
      setSessionCookie(req, res, token);
      const meta = getAccountMetadata(result.username);
      res.status(201).json({
        authenticated: true,
        username: result.username,
        displayName: result.displayName,
        token,
        recoveryCode: result.recoveryCode,
        hasRecoverySetup: meta.hasRecoverySetup,
        recoveryQuestion: meta.recoveryQuestion,
        storageMode: getStorageBackendInfo().mode,
      });
    } catch (err) {
      handleDbError(res, err, 'Unable to save new account to the database.');
    }
  });

  // Legacy setup alias routes cleanly to account registration
  app.post('/api/auth/setup', requireCsrfHeader, async (req, res) => {
    try {
      const result = registerUserAccount({
        username: req.body?.username,
        password: req.body?.password,
        displayName: req.body?.displayName,
        recoveryQuestion: req.body?.recoveryQuestion,
        recoveryAnswer: req.body?.recoveryAnswer,
      });
      if (!result.ok || !result.username) {
        res.status(result.status ?? 400).json({ error: result.error ?? 'Unable to create account.' });
        return;
      }
      const token = createSession(result.username);
      await flushDbToRemote();
      setSessionCookie(req, res, token);
      res.status(201).json({
        authenticated: true,
        username: result.username,
        displayName: result.displayName,
        token,
        recoveryCode: result.recoveryCode,
        storageMode: getStorageBackendInfo().mode,
      });
    } catch (err) {
      handleDbError(res, err, 'Unable to complete account setup.');
    }
  });

  app.post('/api/auth/login', requireCsrfHeader, async (req, res) => {
    const ip = req.ip || 'local';
    const rate = checkLoginRateLimit(ip);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many failed attempts. Try again in ${Math.ceil(rate.retryAfterSec / 60)} minute(s).`,
      });
      return;
    }

    try {
      const username = typeof req.body?.username === 'string' ? req.body.username : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      const result = verifyOwnerLogin(username, password);
      if (!result.ok || !result.username) {
        recordLoginFailure(ip);
        res.status(401).json({ error: 'Invalid username or password.' });
        return;
      }

      resetLoginRateLimit(ip);
      const token = createSession(result.username);
      await flushDbToRemote();
      setSessionCookie(req, res, token);
      const meta = getAccountMetadata(result.username);
      res.json({
        authenticated: true,
        username: result.username,
        displayName: meta.displayName,
        token,
        hasRecoverySetup: meta.hasRecoverySetup,
        recoveryQuestion: meta.recoveryQuestion,
        storageMode: getStorageBackendInfo().mode,
      });
    } catch (err) {
      handleDbError(res, err, 'Unable to establish authenticated session.');
    }
  });

  app.post('/api/auth/recovery-options', requireCsrfHeader, (req, res) => {
    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const optionsPayload = getRecoveryOptionsForUsername(username);
    res.json(optionsPayload);
  });

  app.post('/api/auth/reset-password', requireCsrfHeader, async (req, res) => {
    const ip = req.ip || 'local';
    const rate = checkLoginRateLimit(ip);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many failed attempts. Try again in ${Math.ceil(rate.retryAfterSec / 60)} minute(s).`,
      });
      return;
    }

    try {
      const result = resetUserPassword({
        username: req.body?.username,
        method: req.body?.method,
        recoveryAnswer: req.body?.recoveryAnswer,
        recoveryCode: req.body?.recoveryCode,
        newPassword: req.body?.newPassword,
      });

      if (!result.ok || !result.username) {
        recordLoginFailure(ip);
        res.status(result.status ?? 400).json({ error: result.error ?? 'Unable to reset password.' });
        return;
      }

      resetLoginRateLimit(ip);
      const token = createSession(result.username);
      await flushDbToRemote();
      setSessionCookie(req, res, token);
      const meta = getAccountMetadata(result.username);
      res.json({
        authenticated: true,
        username: result.username,
        displayName: meta.displayName,
        token,
        hasRecoverySetup: meta.hasRecoverySetup,
        recoveryQuestion: meta.recoveryQuestion,
        storageMode: getStorageBackendInfo().mode,
      });
    } catch (err) {
      handleDbError(res, err, 'Unable to save password reset.');
    }
  });

  app.post('/api/auth/logout', requireCsrfHeader, async (req, res) => {
    try {
      const token = extractSessionToken(req);
      revokeSession(token);
      await flushDbToRemote().catch(() => undefined);
      clearSessionCookie(req, res);
      res.json({ ok: true });
    } catch {
      clearSessionCookie(req, res);
      res.json({ ok: true });
    }
  });

  app.post('/api/auth/password', requireCsrfHeader, requireAuth, async (req, res) => {
    try {
      const username = extractAuthUser(req);
      const currentPassword =
        typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

      const result = changeUserPassword(username, currentPassword, newPassword);
      if (!result.ok) {
        res.status(result.status ?? 400).json({ error: result.error ?? 'Failed to update password.' });
        return;
      }

      const freshToken = createSession(username);
      await flushDbToRemote();
      setSessionCookie(req, res, freshToken);
      res.json({ ok: true, token: freshToken, confirmed: true });
    } catch (err) {
      handleDbError(res, err, 'Failed to confirm password update in database.');
    }
  });

  app.post('/api/auth/recovery-settings', requireCsrfHeader, requireAuth, async (req, res) => {
    try {
      const username = extractAuthUser(req);
      const result = updateUserRecoverySettings(username, {
        currentPassword: req.body?.currentPassword,
        recoveryQuestion: req.body?.recoveryQuestion,
        recoveryAnswer: req.body?.recoveryAnswer,
        regenerateRecoveryCode: req.body?.regenerateRecoveryCode,
      });

      if (!result.ok) {
        res
          .status(result.status ?? 400)
          .json({ error: result.error ?? 'Failed to update recovery settings.' });
        return;
      }

      await flushDbToRemote();
      res.json({
        ok: true,
        confirmed: true,
        recoveryCode: result.recoveryCode,
        recoveryQuestion: result.recoveryQuestion,
        hasRecoverySetup: true,
      });
    } catch (err) {
      handleDbError(res, err, 'Failed to confirm recovery settings in database.');
    }
  });

  // ── Real-Time Cross-Device Sync Stream (Authenticated SSE, Per-User) ───

  const MAX_SYNC_STREAMS = 24;
  const activeSyncStreams = new Set<express.Response>();

  app.get('/api/sync/events', requireAuth, (req, res) => {
    const authUser = extractAuthUser(req);
    const db = readDb();
    const slot = getUserWorkspaceSlot(db, authUser);

    // Serverless runtimes (Vercel) cannot hold indefinite open sockets without timing out (HTTP 504).
    // Send the latest DB revision frame immediately and let the client run lightweight fast polling.
    if (isServerless) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('X-Sync-Mode', 'serverless');
      res.end(
        `event: connected\ndata: ${JSON.stringify({
          revision: slot.revision,
          updatedAt: slot.updatedAt,
          mode: 'serverless',
        })}\n\n`
      );
      return;
    }

    if (activeSyncStreams.size >= MAX_SYNC_STREAMS) {
      res.status(429).json({ error: 'Too many active sync connections.' });
      return;
    }

    const userKey = authUser.toLowerCase();

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    activeSyncStreams.add(res);

    res.write(
      `event: connected\ndata: ${JSON.stringify({
        revision: slot.revision,
        updatedAt: slot.updatedAt,
      })}\n\n`
    );

    const unsubscribe = subscribeWorkspaceUpdates((event) => {
      if (res.writableEnded) return;
      if (event.username && event.username.toLowerCase() !== userKey) return;
      res.write(
        `event: workspace_updated\ndata: ${JSON.stringify({
          revision: event.revision,
          updatedAt: event.updatedAt,
          clientId: event.clientId,
        })}\n\n`
      );
    });

    const heartbeat = setInterval(() => {
      if (res.writableEnded) return;
      res.write(': heartbeat\n\n');
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      activeSyncStreams.delete(res);
    });
  });

  // ── Protected Personal Finance Data Routes (Per-User Isolated) ──────────

  app.get('/api/workspace', requireAuth, (req, res) => {
    const authUser = extractAuthUser(req);
    const db = readDb();
    const meta = getAccountMetadata(authUser);
    const slot = getUserWorkspaceSlot(db, authUser, meta.displayName);
    res.json({
      workspace: slot.workspace,
      revision: slot.revision,
      updatedAt: slot.updatedAt,
      storageMode: getStorageBackendInfo().mode,
    });
  });

  app.post('/api/workspace/mutate', requireCsrfHeader, requireAuth, async (req, res) => {
    const authUser = extractAuthUser(req);
    const op = req.body?.op as WorkspaceMutationOp | undefined;
    const payload =
      req.body?.payload && typeof req.body.payload === 'object'
        ? (req.body.payload as Record<string, unknown>)
        : {};
    const mutationId = typeof req.body?.mutationId === 'string' ? req.body.mutationId : undefined;
    const clientId =
      extractClientId(req) ??
      (typeof req.body?.clientId === 'string' ? req.body.clientId.slice(0, 80) : undefined);

    if (!op || typeof op !== 'string') {
      res.status(400).json({ error: 'Mutation operation is required.' });
      return;
    }

    try {
      const outcome = await runDurableWorkspaceTransaction(
        (draft) => applyWorkspaceMutation(draft, op, payload),
        { clientId, mutationId, username: authUser }
      );
      res.json({
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
        duplicate: outcome.duplicate,
        confirmed: true,
        storageMode: getStorageBackendInfo().mode,
      });
    } catch (err) {
      if (err instanceof WorkspaceMutationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      handleDbError(res, err, 'Unable to save changes to the ledger.');
    }
  });

  app.put('/api/workspace', requireCsrfHeader, requireAuth, async (req, res) => {
    const authUser = extractAuthUser(req);
    const validated = validateWorkspaceImport(req.body?.workspace);
    if (!validated) {
      res.status(400).json({ error: 'Invalid workspace payload.' });
      return;
    }

    const baseRevision =
      typeof req.body?.baseRevision === 'number' && Number.isInteger(req.body.baseRevision)
        ? req.body.baseRevision
        : undefined;
    const force = req.body?.force === true;
    const clientId = extractClientId(req);

    try {
      const current = readDb();
      const currentSlot = getUserWorkspaceSlot(current, authUser);
      if (!force && baseRevision !== undefined && baseRevision !== currentSlot.revision) {
        res.status(409).json({
          error: 'Workspace was updated on another device. Synced latest data.',
          workspace: currentSlot.workspace,
          revision: currentSlot.revision,
          updatedAt: currentSlot.updatedAt,
        });
        return;
      }

      const outcome = await runDurableWorkspaceTransaction(
        (draft) => {
          draft.workspace = {
            ...validated,
            settings: {
              ...validated.settings,
              currency: 'INR',
            },
          };
        },
        { clientId, username: authUser }
      );

      res.json({
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
        confirmed: true,
        storageMode: getStorageBackendInfo().mode,
      });
    } catch (err) {
      handleDbError(res, err, 'Unable to save workspace to the database.');
    }
  });

  app.post('/api/workspace/clear', requireCsrfHeader, requireAuth, async (req, res) => {
    const authUser = extractAuthUser(req);
    const clientId = extractClientId(req);
    const meta = getAccountMetadata(authUser);
    try {
      const outcome = await runDurableWorkspaceTransaction(
        (draft) => {
          const currentName = draft.workspace.profile.name || meta.displayName || 'Personal Ledger';
          const currentEmail = draft.workspace.profile.email || '';
          draft.workspace = createEmptyWorkspace(currentName, currentEmail);
        },
        { clientId, username: authUser }
      );
      res.json({
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
        confirmed: true,
        storageMode: getStorageBackendInfo().mode,
      });
    } catch (err) {
      handleDbError(res, err, 'Unable to clear workspace in the database.');
    }
  });

  // ── Transactional Loan & Debt Management Routes ─────────────────────────

  const handleLoanError = (res: express.Response, err: unknown) => {
    if (err instanceof LoanTransactionError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    handleDbError(res, err, 'Unable to complete loan transaction.');
  };

  app.post('/api/loans', requireCsrfHeader, requireAuth, async (req, res) => {
    try {
      const outcome = await runDurableWorkspaceTransaction(
        (draft) => createLoanTx(draft, req.body ?? {}),
        { clientId: extractClientId(req), username: extractAuthUser(req) }
      );
      res.status(201).json({
        loan: outcome.result,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
        confirmed: true,
      });
    } catch (err) {
      handleLoanError(res, err);
    }
  });

  app.post('/api/loans/funds-correction', requireCsrfHeader, requireAuth, async (req, res) => {
    try {
      const outcome = await runDurableWorkspaceTransaction(
        (draft) => manualFundsCorrectionTx(draft, req.body ?? {}),
        { clientId: extractClientId(req), username: extractAuthUser(req) }
      );
      res.status(201).json({
        transaction: outcome.result,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
        confirmed: true,
      });
    } catch (err) {
      handleLoanError(res, err);
    }
  });

  app.put('/api/loans/:id', requireCsrfHeader, requireAuth, async (req, res) => {
    try {
      const outcome = await runDurableWorkspaceTransaction(
        (draft) => updateLoanTx(draft, req.params.id, req.body ?? {}),
        { clientId: extractClientId(req), username: extractAuthUser(req) }
      );
      res.json({
        loan: outcome.result,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
        confirmed: true,
      });
    } catch (err) {
      handleLoanError(res, err);
    }
  });

  app.delete('/api/loans/:id', requireCsrfHeader, requireAuth, async (req, res) => {
    try {
      const removeLinked = req.query.keepTransactions !== 'true';
      const outcome = await runDurableWorkspaceTransaction(
        (draft) => deleteLoanTx(draft, req.params.id, removeLinked),
        { clientId: extractClientId(req), username: extractAuthUser(req) }
      );
      res.json({
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
        confirmed: true,
      });
    } catch (err) {
      handleLoanError(res, err);
    }
  });

  app.post('/api/loans/:id/payments', requireCsrfHeader, requireAuth, async (req, res) => {
    try {
      const outcome = await runDurableWorkspaceTransaction(
        (draft) => recordLoanPaymentTx(draft, req.params.id, req.body ?? {}),
        { clientId: extractClientId(req), username: extractAuthUser(req) }
      );
      res.status(201).json({
        loan: outcome.result.loan,
        payment: outcome.result.payment,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
        confirmed: true,
      });
    } catch (err) {
      handleLoanError(res, err);
    }
  });

  app.delete(
    '/api/loans/:id/payments/:paymentId',
    requireCsrfHeader,
    requireAuth,
    async (req, res) => {
      try {
        const outcome = await runDurableWorkspaceTransaction(
          (draft) => deleteLoanPaymentTx(draft, req.params.id, req.params.paymentId),
          { clientId: extractClientId(req), username: extractAuthUser(req) }
        );
        res.json({
          loan: outcome.result,
          workspace: outcome.workspace,
          revision: outcome.revision,
          updatedAt: outcome.updatedAt,
          confirmed: true,
        });
      } catch (err) {
        handleLoanError(res, err);
      }
    }
  );

  app.post('/api/loans/:id/adjust', requireCsrfHeader, requireAuth, async (req, res) => {
    try {
      const outcome = await runDurableWorkspaceTransaction(
        (draft) => adjustLoanBalanceTx(draft, req.params.id, req.body ?? {}),
        { clientId: extractClientId(req), username: extractAuthUser(req) }
      );
      res.json({
        loan: outcome.result,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
        confirmed: true,
      });
    } catch (err) {
      handleLoanError(res, err);
    }
  });

  // ── Transactional Monthly Salary & Recurring Expense Routes ─────────────

  const handleSalaryError = (res: express.Response, err: unknown) => {
    if (err instanceof SalaryTransactionError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    handleDbError(res, err, 'Unable to complete salary or recurring expense update.');
  };

  app.put('/api/salary/config', requireCsrfHeader, requireAuth, async (req, res) => {
    try {
      const outcome = await runDurableWorkspaceTransaction(
        (draft) => saveSalaryConfigTx(draft, req.body ?? {}),
        { clientId: extractClientId(req), username: extractAuthUser(req) }
      );
      res.json({
        salaryConfig: outcome.result,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
        confirmed: true,
      });
    } catch (err) {
      handleSalaryError(res, err);
    }
  });

  app.post('/api/salary/records', requireCsrfHeader, requireAuth, async (req, res) => {
    try {
      const outcome = await runDurableWorkspaceTransaction(
        (draft) => upsertSalaryRecordTx(draft, req.body ?? {}),
        { clientId: extractClientId(req), username: extractAuthUser(req) }
      );
      res.status(201).json({
        record: outcome.result,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
        confirmed: true,
      });
    } catch (err) {
      handleSalaryError(res, err);
    }
  });

  app.post(
    '/api/salary/records/:id/mark-received',
    requireCsrfHeader,
    requireAuth,
    async (req, res) => {
      try {
        const outcome = await runDurableWorkspaceTransaction(
          (draft) => markSalaryReceivedTx(draft, req.params.id, req.body ?? {}),
          { clientId: extractClientId(req), username: extractAuthUser(req) }
        );
        res.json({
          record: outcome.result,
          workspace: outcome.workspace,
          revision: outcome.revision,
          updatedAt: outcome.updatedAt,
          confirmed: true,
        });
      } catch (err) {
        handleSalaryError(res, err);
      }
    }
  );

  app.delete('/api/salary/records/:id', requireCsrfHeader, requireAuth, async (req, res) => {
    try {
      const outcome = await runDurableWorkspaceTransaction(
        (draft) => deleteSalaryRecordTx(draft, req.params.id),
        { clientId: extractClientId(req), username: extractAuthUser(req) }
      );
      res.json({
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
        confirmed: true,
      });
    } catch (err) {
      handleSalaryError(res, err);
    }
  });

  app.post('/api/recurring/:id/record-month', requireCsrfHeader, requireAuth, async (req, res) => {
    try {
      const outcome = await runDurableWorkspaceTransaction(
        (draft) => recordRecurringForMonthTx(draft, req.params.id, req.body ?? {}),
        { clientId: extractClientId(req), username: extractAuthUser(req) }
      );
      res.status(201).json({
        transaction: outcome.result,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
        confirmed: true,
      });
    } catch (err) {
      handleSalaryError(res, err);
    }
  });

  if (includeApiFallbacks) {
    // Return structured JSON 404 for unknown /api/* routes instead of SPA HTML
    app.use('/api', (_req, res) => {
      res.status(404).json({ error: 'API endpoint not found.' });
    });

    // Ensure any unhandled /api/* error returns structured JSON without leaking internal details
    app.use(
      (err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
        if (!req.path.startsWith('/api')) {
          next(err);
          return;
        }
        if (res.headersSent) return;
        const errObj = err as { status?: number; type?: string } | null;
        if (errObj?.type === 'entity.parse.failed' || errObj?.status === 400) {
          res.status(400).json({ error: 'Invalid JSON request body.' });
          return;
        }
        if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
          res.status(413).json({ error: 'Request payload is too large.' });
          return;
        }
        res.status(500).json({ error: 'Unexpected server error.' });
      }
    );
  }

  return app;
}

import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import path from 'path';
import {
  checkLoginRateLimit,
  clearSessionCookie,
  createSession,
  extractSessionToken,
  getAuthenticatedSession,
  getConfiguredOwnerHash,
  hasConfiguredCredentials,
  hashPasswordScrypt,
  requireAuth,
  requireCsrfHeader,
  resetLoginRateLimit,
  revokeAllSessions,
  revokeSession,
  setSessionCookie,
  verifyOwnerLogin,
  verifyPasswordScrypt,
} from './server/auth.ts';
import {
  readDb,
  runWorkspaceTransaction,
  subscribeWorkspaceUpdates,
  writeDb,
} from './server/store.ts';
import {
  applyWorkspaceMutation,
  WorkspaceMutationError,
  type WorkspaceMutationOp,
} from './server/workspaceEngine.ts';
import {
  adjustLoanBalanceTx,
  createLoanTx,
  deleteLoanPaymentTx,
  deleteLoanTx,
  LoanTransactionError,
  manualFundsCorrectionTx,
  recordLoanPaymentTx,
  updateLoanTx,
} from './server/loanEngine.ts';
import {
  deleteSalaryRecordTx,
  markSalaryReceivedTx,
  recordRecurringForMonthTx,
  SalaryTransactionError,
  saveSalaryConfigTx,
  upsertSalaryRecordTx,
} from './server/salaryEngine.ts';
import { createEmptyWorkspace } from './src/data/seedData.ts';
import { validateWorkspaceImport } from './src/utils/finance.ts';

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Baseline security headers (avoid X-Frame-Options so iframe preview works)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  // ── Authentication Routes ───────────────────────────────────────────────

  app.get('/api/auth/status', (req, res) => {
    const { configured, usesEnvCredentials } = hasConfiguredCredentials();
    const session = getAuthenticatedSession(req);
    res.json({
      authenticated: Boolean(session),
      needsSetup: !configured,
      usesEnvCredentials,
      username: session?.username,
    });
  });

  // One-time private owner setup (permanently locked once claimed or env credentials exist)
  app.post('/api/auth/setup', requireCsrfHeader, (req, res) => {
    const { configured } = hasConfiguredCredentials();
    if (configured) {
      res.status(403).json({ error: 'Owner credentials are already configured.' });
      return;
    }

    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const displayName =
      typeof req.body?.displayName === 'string' && req.body.displayName.trim().length >= 2
        ? req.body.displayName.trim().slice(0, 80)
        : username;

    if (username.length < 3 || username.length > 50 || !/^[a-zA-Z0-9._@-]+$/.test(username)) {
      res.status(400).json({
        error: 'Username must be 3–50 characters (letters, numbers, dot, underscore, hyphen, or @).',
      });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }

    const db = readDb();
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPasswordScrypt(password, salt);
    const nowIso = new Date().toISOString();

    db.owner = {
      username,
      salt,
      passwordHash,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.workspace = createEmptyWorkspace(displayName, '');
    writeDb(db);

    const token = createSession(username);
    setSessionCookie(req, res, token);
    res.status(201).json({
      authenticated: true,
      username,
      token,
    });
  });

  app.post('/api/auth/login', requireCsrfHeader, (req, res) => {
    const ip = req.ip || 'local';
    const rate = checkLoginRateLimit(ip);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many failed attempts. Try again in ${Math.ceil(rate.retryAfterSec / 60)} minute(s).`,
      });
      return;
    }

    const { configured } = hasConfiguredCredentials();
    if (!configured) {
      res.status(409).json({ error: 'Initial owner setup is required before signing in.' });
      return;
    }

    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    const result = verifyOwnerLogin(username, password);
    if (!result.ok || !result.username) {
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    resetLoginRateLimit(ip);
    const token = createSession(result.username);
    setSessionCookie(req, res, token);
    res.json({
      authenticated: true,
      username: result.username,
      token,
    });
  });

  app.post('/api/auth/logout', requireCsrfHeader, (req, res) => {
    const token = extractSessionToken(req);
    revokeSession(token);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post('/api/auth/password', requireCsrfHeader, requireAuth, (req, res) => {
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be between 8 and 128 characters.' });
      return;
    }

    const db = readDb();
    const activeOwner =
      db.owner &&
      db.owner.rotatedByOwner === true &&
      db.owner.username.toLowerCase() === getConfiguredOwnerHash().username.toLowerCase()
        ? db.owner
        : getConfiguredOwnerHash();

    if (!verifyPasswordScrypt(currentPassword, activeOwner.salt, activeOwner.passwordHash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const newSalt = crypto.randomBytes(16).toString('hex');
    const newHash = hashPasswordScrypt(newPassword, newSalt);
    db.owner = {
      username: activeOwner.username,
      salt: newSalt,
      passwordHash: newHash,
      createdAt: db.owner?.createdAt ?? nowIso,
      updatedAt: nowIso,
      rotatedByOwner: true,
    };
    writeDb(db);

    // Revoke all previous sessions and issue a fresh one for current device
    revokeAllSessions();
    const freshToken = createSession(db.owner.username);
    setSessionCookie(req, res, freshToken);
    res.json({ ok: true, token: freshToken });
  });

  const extractClientId = (req: express.Request): string | undefined => {
    const raw = req.headers['x-alder-client-id'];
    if (typeof raw === 'string' && raw.trim().length > 0) {
      return raw.trim().slice(0, 80);
    }
    return undefined;
  };

  // ── Real-Time Cross-Device Sync Stream (Authenticated SSE) ──────────────

  const MAX_SYNC_STREAMS = 15;
  const activeSyncStreams = new Set<express.Response>();

  app.get('/api/sync/events', requireAuth, (req, res) => {
    if (activeSyncStreams.size >= MAX_SYNC_STREAMS) {
      res.status(429).json({ error: 'Too many active sync connections.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    activeSyncStreams.add(res);

    const db = readDb();
    res.write(
      `event: connected\ndata: ${JSON.stringify({
        revision: db.revision,
        updatedAt: db.updatedAt,
      })}\n\n`
    );

    const unsubscribe = subscribeWorkspaceUpdates((event) => {
      if (res.writableEnded) return;
      res.write(`event: workspace_updated\ndata: ${JSON.stringify(event)}\n\n`);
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

  // ── Protected Personal Finance Data Routes ──────────────────────────────

  app.get('/api/workspace', requireAuth, (_req, res) => {
    const db = readDb();
    res.json({
      workspace: db.workspace,
      revision: db.revision,
      updatedAt: db.updatedAt,
    });
  });

  app.post('/api/workspace/mutate', requireCsrfHeader, requireAuth, (req, res) => {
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
      const outcome = runWorkspaceTransaction(
        (draft) => applyWorkspaceMutation(draft, op, payload),
        { clientId, mutationId }
      );
      res.json({
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
        duplicate: outcome.duplicate,
      });
    } catch (err) {
      if (err instanceof WorkspaceMutationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Unable to save changes to the ledger.' });
    }
  });

  app.put('/api/workspace', requireCsrfHeader, requireAuth, (req, res) => {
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

    const current = readDb();
    if (!force && baseRevision !== undefined && baseRevision !== current.revision) {
      res.status(409).json({
        error: 'Workspace was updated on another device. Synced latest data.',
        workspace: current.workspace,
        revision: current.revision,
        updatedAt: current.updatedAt,
      });
      return;
    }

    const outcome = runWorkspaceTransaction(
      (draft) => {
        draft.workspace = {
          ...validated,
          settings: {
            ...validated.settings,
            currency: 'INR',
          },
        };
      },
      { clientId }
    );

    res.json({
      workspace: outcome.workspace,
      revision: outcome.revision,
      updatedAt: outcome.updatedAt,
    });
  });

  app.post('/api/workspace/clear', requireCsrfHeader, requireAuth, (req, res) => {
    const clientId = extractClientId(req);
    const outcome = runWorkspaceTransaction(
      (draft) => {
        const currentName = draft.workspace.profile.name || draft.owner?.username || 'Personal Ledger';
        const currentEmail = draft.workspace.profile.email || '';
        draft.workspace = createEmptyWorkspace(currentName, currentEmail);
      },
      { clientId }
    );
    res.json({
      workspace: outcome.workspace,
      revision: outcome.revision,
      updatedAt: outcome.updatedAt,
    });
  });

  // ── Transactional Loan & Debt Management Routes ─────────────────────────

  const handleLoanError = (res: express.Response, err: unknown) => {
    if (err instanceof LoanTransactionError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Unable to complete loan transaction.' });
  };

  app.post('/api/loans', requireCsrfHeader, requireAuth, (req, res) => {
    try {
      const outcome = runWorkspaceTransaction(
        (draft) => createLoanTx(draft, req.body ?? {}),
        { clientId: extractClientId(req) }
      );
      res.status(201).json({
        loan: outcome.result,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
      });
    } catch (err) {
      handleLoanError(res, err);
    }
  });

  app.post('/api/loans/funds-correction', requireCsrfHeader, requireAuth, (req, res) => {
    try {
      const outcome = runWorkspaceTransaction(
        (draft) => manualFundsCorrectionTx(draft, req.body ?? {}),
        { clientId: extractClientId(req) }
      );
      res.status(201).json({
        transaction: outcome.result,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
      });
    } catch (err) {
      handleLoanError(res, err);
    }
  });

  app.put('/api/loans/:id', requireCsrfHeader, requireAuth, (req, res) => {
    try {
      const outcome = runWorkspaceTransaction(
        (draft) => updateLoanTx(draft, req.params.id, req.body ?? {}),
        { clientId: extractClientId(req) }
      );
      res.json({
        loan: outcome.result,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
      });
    } catch (err) {
      handleLoanError(res, err);
    }
  });

  app.delete('/api/loans/:id', requireCsrfHeader, requireAuth, (req, res) => {
    try {
      const removeLinked = req.query.keepTransactions !== 'true';
      const outcome = runWorkspaceTransaction(
        (draft) => deleteLoanTx(draft, req.params.id, removeLinked),
        { clientId: extractClientId(req) }
      );
      res.json({
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
      });
    } catch (err) {
      handleLoanError(res, err);
    }
  });

  app.post('/api/loans/:id/payments', requireCsrfHeader, requireAuth, (req, res) => {
    try {
      const outcome = runWorkspaceTransaction(
        (draft) => recordLoanPaymentTx(draft, req.params.id, req.body ?? {}),
        { clientId: extractClientId(req) }
      );
      res.status(201).json({
        loan: outcome.result.loan,
        payment: outcome.result.payment,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
      });
    } catch (err) {
      handleLoanError(res, err);
    }
  });

  app.delete('/api/loans/:id/payments/:paymentId', requireCsrfHeader, requireAuth, (req, res) => {
    try {
      const outcome = runWorkspaceTransaction(
        (draft) => deleteLoanPaymentTx(draft, req.params.id, req.params.paymentId),
        { clientId: extractClientId(req) }
      );
      res.json({
        loan: outcome.result,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
      });
    } catch (err) {
      handleLoanError(res, err);
    }
  });

  app.post('/api/loans/:id/adjust', requireCsrfHeader, requireAuth, (req, res) => {
    try {
      const outcome = runWorkspaceTransaction(
        (draft) => adjustLoanBalanceTx(draft, req.params.id, req.body ?? {}),
        { clientId: extractClientId(req) }
      );
      res.json({
        loan: outcome.result,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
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
    res.status(500).json({ error: 'Unable to complete salary or recurring expense update.' });
  };

  app.put('/api/salary/config', requireCsrfHeader, requireAuth, (req, res) => {
    try {
      const outcome = runWorkspaceTransaction(
        (draft) => saveSalaryConfigTx(draft, req.body ?? {}),
        { clientId: extractClientId(req) }
      );
      res.json({
        salaryConfig: outcome.result,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
      });
    } catch (err) {
      handleSalaryError(res, err);
    }
  });

  app.post('/api/salary/records', requireCsrfHeader, requireAuth, (req, res) => {
    try {
      const outcome = runWorkspaceTransaction(
        (draft) => upsertSalaryRecordTx(draft, req.body ?? {}),
        { clientId: extractClientId(req) }
      );
      res.status(201).json({
        record: outcome.result,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
      });
    } catch (err) {
      handleSalaryError(res, err);
    }
  });

  app.post('/api/salary/records/:id/mark-received', requireCsrfHeader, requireAuth, (req, res) => {
    try {
      const outcome = runWorkspaceTransaction(
        (draft) => markSalaryReceivedTx(draft, req.params.id, req.body ?? {}),
        { clientId: extractClientId(req) }
      );
      res.json({
        record: outcome.result,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
      });
    } catch (err) {
      handleSalaryError(res, err);
    }
  });

  app.delete('/api/salary/records/:id', requireCsrfHeader, requireAuth, (req, res) => {
    try {
      const outcome = runWorkspaceTransaction(
        (draft) => deleteSalaryRecordTx(draft, req.params.id),
        { clientId: extractClientId(req) }
      );
      res.json({
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
      });
    } catch (err) {
      handleSalaryError(res, err);
    }
  });

  app.post('/api/recurring/:id/record-month', requireCsrfHeader, requireAuth, (req, res) => {
    try {
      const outcome = runWorkspaceTransaction(
        (draft) => recordRecurringForMonthTx(draft, req.params.id, req.body ?? {}),
        { clientId: extractClientId(req) }
      );
      res.status(201).json({
        transaction: outcome.result,
        workspace: outcome.workspace,
        revision: outcome.revision,
        updatedAt: outcome.updatedAt,
      });
    } catch (err) {
      handleSalaryError(res, err);
    }
  });

  // Ensure any unhandled /api/* error returns structured JSON rather than HTML
  app.use('/api', (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : 'Unexpected server error.';
    if (!res.headersSent) {
      res.status(500).json({ error: message });
    }
  });

  // ── Frontend Asset Serving (Vite Dev Middleware / Prod Static) ──────────

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Alder Personal Finance server running on http://localhost:${PORT}`);
  });
}

startServer();

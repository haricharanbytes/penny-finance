import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  checkLoginRateLimit,
  clearSessionCookie,
  createSession,
  extractSessionToken,
  getAuthenticatedSession,
  getEnvCredentials,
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
import { readDb, writeDb } from './server/store.ts';
import { createEmptyWorkspace, createSeedWorkspace } from './src/data/seedData.ts';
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
    db.workspace = createSeedWorkspace(displayName, '');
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
    if (getEnvCredentials()) {
      res.status(400).json({
        error: 'Credentials are managed via server environment secrets (OWNER_PASSWORD).',
      });
      return;
    }

    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be between 8 and 128 characters.' });
      return;
    }

    const db = readDb();
    if (!db.owner) {
      res.status(400).json({ error: 'Owner credential record not found.' });
      return;
    }

    if (!verifyPasswordScrypt(currentPassword, db.owner.salt, db.owner.passwordHash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const newSalt = crypto.randomBytes(16).toString('hex');
    const newHash = hashPasswordScrypt(newPassword, newSalt);
    db.owner = {
      ...db.owner,
      salt: newSalt,
      passwordHash: newHash,
      updatedAt: new Date().toISOString(),
    };
    writeDb(db);

    // Revoke all previous sessions and issue a fresh one for current device
    revokeAllSessions();
    const freshToken = createSession(db.owner.username);
    setSessionCookie(req, res, freshToken);
    res.json({ ok: true, token: freshToken });
  });

  // ── Protected Personal Finance Data Routes ──────────────────────────────

  app.get('/api/workspace', requireAuth, (_req, res) => {
    const db = readDb();
    res.json({ workspace: db.workspace });
  });

  app.put('/api/workspace', requireCsrfHeader, requireAuth, (req, res) => {
    const validated = validateWorkspaceImport(req.body?.workspace);
    if (!validated) {
      res.status(400).json({ error: 'Invalid workspace payload.' });
      return;
    }

    const db = readDb();
    db.workspace = {
      ...validated,
      settings: {
        ...validated.settings,
        currency: 'INR',
      },
    };
    writeDb(db);
    res.json({ workspace: db.workspace });
  });

  app.post('/api/workspace/reset-sample', requireCsrfHeader, requireAuth, (_req, res) => {
    const db = readDb();
    const currentName = db.workspace.profile.name || db.owner?.username || 'Personal Ledger';
    const currentEmail = db.workspace.profile.email || '';
    db.workspace = createSeedWorkspace(currentName, currentEmail);
    writeDb(db);
    res.json({ workspace: db.workspace });
  });

  app.post('/api/workspace/clear', requireCsrfHeader, requireAuth, (_req, res) => {
    const db = readDb();
    const currentName = db.workspace.profile.name || db.owner?.username || 'Personal Ledger';
    const currentEmail = db.workspace.profile.email || '';
    db.workspace = createEmptyWorkspace(currentName, currentEmail);
    writeDb(db);
    res.json({ workspace: db.workspace });
  });

  // ── Frontend Asset Serving (Vite Dev Middleware / Prod Static) ──────────

  if (process.env.NODE_ENV !== 'production') {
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

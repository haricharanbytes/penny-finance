import type { StoredAccount, WorkspaceData } from '../types/finance';
import { createEmptyWorkspace, createSeedWorkspace } from '../data/seedData';
import { validateWorkspaceImport } from './finance';

const ACCOUNTS_KEY = 'alder_accounts_v1';
const SESSION_KEY = 'alder_session_v1';
const WORKSPACE_PREFIX = 'alder_workspace_v1_';
const DEMO_ACCOUNT_ID = 'acct-demo-alder';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(bytes);
}

export async function hashPassword(password: string, salt: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const derived = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: enc.encode(salt),
        iterations: 100_000,
        hash: 'SHA-256',
      },
      keyMaterial,
      256
    );
    return bytesToHex(new Uint8Array(derived));
  }
  // Fallback deterministic digest if Web Crypto subtle is unavailable
  let h = 2166136261;
  const input = `${salt}:${password}`;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fallback-${(h >>> 0).toString(16)}`;
}

export function listAccounts(): StoredAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAccounts(accounts: StoredAccount[]): void {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
}

export function getActiveAccount(): StoredAccount | null {
  const sessionId = localStorage.getItem(SESSION_KEY);
  if (!sessionId) return null;
  return listAccounts().find((a) => a.id === sessionId) ?? null;
}

export function setActiveSession(accountId: string | null): void {
  if (accountId) {
    localStorage.setItem(SESSION_KEY, accountId);
  } else {
    localStorage.removeItem(SESSION_KEY);
  }
}

export function loadWorkspace(account: StoredAccount): WorkspaceData {
  try {
    const raw = localStorage.getItem(`${WORKSPACE_PREFIX}${account.id}`);
    if (raw) {
      const validated = validateWorkspaceImport(JSON.parse(raw));
      if (validated) return validated;
    }
  } catch {
    // ignore corrupted data and recreate
  }
  const initial = account.isDemo
    ? createSeedWorkspace(account.name, account.email)
    : createEmptyWorkspace(account.name, account.email);
  saveWorkspace(account.id, initial);
  return initial;
}

export function saveWorkspace(accountId: string, workspace: WorkspaceData): void {
  localStorage.setItem(`${WORKSPACE_PREFIX}${accountId}`, JSON.stringify(workspace));
}

export async function signInDemoAccount(): Promise<{ account: StoredAccount; workspace: WorkspaceData }> {
  const accounts = listAccounts();
  let demo = accounts.find((a) => a.id === DEMO_ACCOUNT_ID);
  if (!demo) {
    const salt = generateSalt();
    const passwordHash = await hashPassword('demo-alder-2026', salt);
    demo = {
      id: DEMO_ACCOUNT_ID,
      email: 'alex@alder.finance',
      name: 'Alex Rivera',
      salt,
      passwordHash,
      isDemo: true,
      createdAt: new Date().toISOString(),
    };
    saveAccounts([...accounts, demo]);
  }
  setActiveSession(demo.id);
  const workspace = loadWorkspace(demo);
  return { account: demo, workspace };
}

export async function registerAccount(params: {
  name: string;
  email: string;
  password: string;
  includeStarterData: boolean;
}): Promise<{ ok: true; account: StoredAccount; workspace: WorkspaceData } | { ok: false; error: string }> {
  const cleanName = params.name.trim();
  const cleanEmail = params.email.trim().toLowerCase();

  if (cleanName.length < 2) {
    return { ok: false, error: 'Please enter your full name (at least 2 characters).' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  if (params.password.length < 6) {
    return { ok: false, error: 'Password must be at least 6 characters.' };
  }

  const accounts = listAccounts();
  if (accounts.some((a) => a.email.toLowerCase() === cleanEmail)) {
    return { ok: false, error: 'An account with this email already exists. Please sign in.' };
  }

  const salt = generateSalt();
  const passwordHash = await hashPassword(params.password, salt);
  const account: StoredAccount = {
    id: `acct-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    email: cleanEmail,
    name: cleanName,
    salt,
    passwordHash,
    createdAt: new Date().toISOString(),
  };

  saveAccounts([...accounts, account]);
  const workspace = params.includeStarterData
    ? createSeedWorkspace(cleanName, cleanEmail)
    : createEmptyWorkspace(cleanName, cleanEmail);
  saveWorkspace(account.id, workspace);
  setActiveSession(account.id);

  return { ok: true, account, workspace };
}

export async function signInAccount(
  email: string,
  password: string
): Promise<{ ok: true; account: StoredAccount; workspace: WorkspaceData } | { ok: false; error: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) {
    return { ok: false, error: 'Enter both your email and password.' };
  }
  const account = listAccounts().find((a) => a.email.toLowerCase() === cleanEmail);
  if (!account) {
    return { ok: false, error: 'No account found with that email address.' };
  }
  const candidateHash = await hashPassword(password, account.salt);
  if (candidateHash !== account.passwordHash) {
    return { ok: false, error: 'Incorrect password. Please try again.' };
  }
  setActiveSession(account.id);
  const workspace = loadWorkspace(account);
  return { ok: true, account, workspace };
}

export async function updateAccountPassword(
  accountId: string,
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean; error?: string }> {
  if (newPassword.length < 6) {
    return { ok: false, error: 'New password must be at least 6 characters.' };
  }
  const accounts = listAccounts();
  const idx = accounts.findIndex((a) => a.id === accountId);
  if (idx === -1) return { ok: false, error: 'Account not found.' };

  const target = accounts[idx];
  if (!target.isDemo) {
    const checkHash = await hashPassword(currentPassword, target.salt);
    if (checkHash !== target.passwordHash) {
      return { ok: false, error: 'Current password is incorrect.' };
    }
  }

  const newSalt = generateSalt();
  const newHash = await hashPassword(newPassword, newSalt);
  const updated = [...accounts];
  updated[idx] = { ...target, salt: newSalt, passwordHash: newHash };
  saveAccounts(updated);
  return { ok: true };
}

export function deleteAccountData(accountId: string): void {
  localStorage.removeItem(`${WORKSPACE_PREFIX}${accountId}`);
}

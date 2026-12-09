import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyWorkspace } from '../data/seedData';
import {
  decodeTransferSnapshot,
  encodeTransferSnapshot,
  hasFinancialData,
  mergeWorkspaces,
  reconcileLocalAndServerState,
  type PersistedLocalLedger,
} from './localPersistence';

test('hasFinancialData distinguishes clean ₹0 workspace from user-populated workspace', () => {
  const empty = createEmptyWorkspace('Personal Ledger', '');
  assert.equal(hasFinancialData(empty), false);

  const withTx = {
    ...empty,
    transactions: [
      {
        id: 'tx-1',
        title: 'Groceries',
        amount: 1200,
        type: 'expense' as const,
        categoryId: 'cat-groceries',
        date: '2026-12-08',
        notes: '',
        tags: [],
        recurrence: 'none' as const,
        paymentMethod: 'UPI',
        createdAt: '2026-12-08T10:00:00.000Z',
      },
    ],
  };
  assert.equal(hasFinancialData(withTx), true);
});

test('mergeWorkspaces merges independent device records cleanly without duplicating entries', () => {
  const deviceA = createEmptyWorkspace('Arjun', 'arjun@example.com');
  deviceA.transactions = [
    {
      id: 'tx-salary',
      title: 'Monthly Salary',
      amount: 90000,
      type: 'income',
      categoryId: 'cat-salary',
      date: '2026-12-01',
      notes: '',
      tags: ['salary'],
      recurrence: 'monthly',
      paymentMethod: 'Bank Transfer',
      createdAt: '2026-12-01T09:00:00.000Z',
    },
    {
      id: 'tx-rent',
      title: 'Rent',
      amount: 20000,
      type: 'expense',
      categoryId: 'cat-rent',
      date: '2026-12-02',
      notes: '',
      tags: [],
      recurrence: 'monthly',
      paymentMethod: 'UPI',
      createdAt: '2026-12-02T09:00:00.000Z',
    },
  ];
  deviceA.subscriptions = [
    {
      id: 'sub-rent',
      name: 'House Rent',
      amount: 20000,
      categoryId: 'cat-rent',
      frequency: 'monthly',
      nextDueDate: '2027-01-02',
      reminderDays: 3,
      autoPay: false,
      status: 'active',
      notes: '',
      paidMonths: ['2026-11'],
    },
  ];

  const deviceB = createEmptyWorkspace('Arjun', 'arjun@example.com');
  deviceB.transactions = [
    deviceA.transactions[0], // duplicate ID should not be duplicated
    {
      id: 'tx-food',
      title: 'Swiggy Dinner',
      amount: 1450,
      type: 'expense',
      categoryId: 'cat-food',
      date: '2026-12-08',
      notes: '',
      tags: ['food'],
      recurrence: 'none',
      paymentMethod: 'UPI',
      createdAt: '2026-12-08T14:00:00.000Z',
    },
  ];
  deviceB.subscriptions = [
    {
      ...deviceA.subscriptions[0],
      paidMonths: ['2026-12'],
    },
  ];
  deviceB.goals = [
    {
      id: 'goal-1',
      name: 'Emergency Fund',
      targetAmount: 100000,
      currentAmount: 25000,
      deadline: '2027-06-01',
      category: 'Emergency',
      notes: '',
    },
  ];

  const merged = mergeWorkspaces(deviceA, deviceB);

  assert.equal(merged.transactions.length, 3);
  assert.ok(merged.transactions.some((t) => t.id === 'tx-salary'));
  assert.ok(merged.transactions.some((t) => t.id === 'tx-rent'));
  assert.ok(merged.transactions.some((t) => t.id === 'tx-food'));
  assert.deepEqual(merged.subscriptions[0].paidMonths, ['2026-11', '2026-12']);
  assert.equal(merged.goals.length, 1);
  assert.equal(merged.settings.currency, 'INR');
});

test('reconcileLocalAndServerState recovers from ephemeral server reset without resurrecting intentional clears', () => {
  const empty = createEmptyWorkspace('Personal Ledger', '');
  const populated = createEmptyWorkspace('Arjun', '');
  populated.transactions = [
    {
      id: 'tx-1',
      title: 'Freelance Design',
      amount: 35000,
      type: 'income',
      categoryId: 'cat-freelance',
      date: '2026-12-08',
      notes: '',
      tags: [],
      recurrence: 'none',
      paymentMethod: 'Bank Transfer',
      createdAt: '2026-12-08T10:00:00.000Z',
    },
  ];

  const localLedger: PersistedLocalLedger = {
    schemaVersion: 1,
    ownerKey: 'arjun',
    revision: 5,
    updatedAt: '2026-12-08T10:00:00.000Z',
    savedLocallyAt: '2026-12-08T10:00:01.000Z',
    workspace: populated,
    pendingMutationCount: 0,
  };

  // 1. Server restarted with ephemeral empty disk (rev 0) -> recover from local!
  const recovery = reconcileLocalAndServerState({
    local: localLedger,
    serverWorkspace: empty,
    serverRevision: 0,
    serverUpdatedAt: '2026-12-08T11:00:00.000Z',
  });
  assert.equal(recovery.kind, 'restore_server_from_local');
  assert.equal(recovery.workspace.transactions.length, 1);

  // 2. Intentional Clear All Data on another device (server rev 6 > local rev 5) -> honor clear!
  const cleared = reconcileLocalAndServerState({
    local: localLedger,
    serverWorkspace: empty,
    serverRevision: 6,
    serverUpdatedAt: '2026-12-08T11:05:00.000Z',
  });
  assert.equal(cleared.kind, 'use_server');
  assert.equal(cleared.workspace.transactions.length, 0);

  // 3. Offline local mutation + another device updated server -> merge cleanly!
  const remotePopulated = createEmptyWorkspace('Arjun', '');
  remotePopulated.transactions = [
    {
      id: 'tx-remote',
      title: 'Electricity Bill',
      amount: 2400,
      type: 'expense',
      categoryId: 'cat-utilities',
      date: '2026-12-08',
      notes: '',
      tags: [],
      recurrence: 'monthly',
      paymentMethod: 'UPI',
      createdAt: '2026-12-08T11:10:00.000Z',
    },
  ];
  const diverged = reconcileLocalAndServerState({
    local: localLedger,
    serverWorkspace: remotePopulated,
    serverRevision: 7,
    serverUpdatedAt: '2026-12-08T11:10:00.000Z',
    hasPendingLocalMutations: true,
  });
  assert.equal(diverged.kind, 'merge_and_push');
  assert.equal(diverged.workspace.transactions.length, 2);
});

test('encodeTransferSnapshot and decodeTransferSnapshot preserve UTF-8 symbols and INR data cleanly', () => {
  const ws = createEmptyWorkspace('Arjun ₹', 'arjun@example.com');
  ws.transactions = [
    {
      id: 'tx-chai',
      title: 'Chai & Snacks ☕ ₹120',
      amount: 120,
      type: 'expense',
      categoryId: 'cat-food',
      date: '2026-12-08',
      notes: 'Evening break',
      tags: ['snacks'],
      recurrence: 'none',
      paymentMethod: 'UPI',
      createdAt: '2026-12-08T12:00:00.000Z',
    },
  ];

  const encoded = encodeTransferSnapshot(ws);
  assert.ok(encoded.startsWith('ALDER1:'));
  const decoded = decodeTransferSnapshot(encoded);
  assert.ok(decoded);
  assert.equal(decoded.profile.name, 'Arjun ₹');
  assert.equal(decoded.transactions.length, 1);
  assert.equal(decoded.transactions[0].title, 'Chai & Snacks ☕ ₹120');
  assert.equal(decodeTransferSnapshot('not-valid-snapshot'), null);
});

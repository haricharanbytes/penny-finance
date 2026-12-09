import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  readDb,
  resetDbCacheForTests,
  runWorkspaceTransaction,
  subscribeWorkspaceUpdates,
  type WorkspaceUpdateEvent,
} from './store.ts';
import { applyWorkspaceMutation, WorkspaceMutationError } from './workspaceEngine.ts';

function withTempDataDir(fn: (dir: string) => void): void {
  const prev = process.env.ALDER_DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alder-sync-test-'));
  process.env.ALDER_DATA_DIR = dir;
  resetDbCacheForTests();
  try {
    fn(dir);
  } finally {
    resetDbCacheForTests();
    if (prev === undefined) {
      delete process.env.ALDER_DATA_DIR;
    } else {
      process.env.ALDER_DATA_DIR = prev;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('concurrent mutations from two devices merge cleanly with monotonic revisions and broadcast events', () => {
  withTempDataDir(() => {
    const events: WorkspaceUpdateEvent[] = [];
    const unsub = subscribeWorkspaceUpdates((ev) => events.push(ev));

    try {
      const r1 = runWorkspaceTransaction(
        (draft) =>
          applyWorkspaceMutation(draft, 'add_transaction', {
            id: 'tx-device-a',
            title: 'Monthly Rent',
            amount: 18000,
            type: 'expense',
            categoryId: 'cat-rent',
            date: '2026-12-08',
            paymentMethod: 'Bank Transfer',
          }),
        { clientId: 'device-a', mutationId: 'mut-a-1' }
      );

      const r2 = runWorkspaceTransaction(
        (draft) =>
          applyWorkspaceMutation(draft, 'add_transaction', {
            id: 'tx-device-b',
            title: 'Swiggy Dinner',
            amount: 850,
            type: 'expense',
            categoryId: 'cat-food',
            date: '2026-12-08',
            paymentMethod: 'UPI',
          }),
        { clientId: 'device-b', mutationId: 'mut-b-1' }
      );

      assert.equal(r1.revision, 1);
      assert.equal(r2.revision, 2);
      assert.equal(r2.workspace.transactions.length, 2);
      assert.ok(r2.workspace.transactions.some((t) => t.id === 'tx-device-a' && t.amount === 18000));
      assert.ok(r2.workspace.transactions.some((t) => t.id === 'tx-device-b' && t.amount === 850));

      assert.equal(events.length, 2);
      assert.equal(events[0].clientId, 'device-a');
      assert.equal(events[0].revision, 1);
      assert.equal(events[1].clientId, 'device-b');
      assert.equal(events[1].revision, 2);
    } finally {
      unsub();
    }
  });
});

test('idempotent mutationId deduplicates network retries without duplicating records or balances', () => {
  withTempDataDir(() => {
    const first = runWorkspaceTransaction(
      (draft) =>
        applyWorkspaceMutation(draft, 'upsert_goal', {
          id: 'goal-1',
          name: 'Emergency Fund',
          targetAmount: 100000,
          currentAmount: 0,
          deadline: '2027-03-31',
          category: 'Emergency',
        }),
      { clientId: 'device-a', mutationId: 'mut-goal-create' }
    );
    assert.equal(first.duplicate, false);
    assert.equal(first.revision, 1);

    const contrib1 = runWorkspaceTransaction(
      (draft) =>
        applyWorkspaceMutation(draft, 'contribute_goal', {
          id: 'goal-1',
          amount: 15000,
          logTransaction: true,
          todayIso: '2026-12-08',
          txId: 'tx-goal-1',
        }),
      { clientId: 'device-a', mutationId: 'mut-contrib-1' }
    );
    assert.equal(contrib1.duplicate, false);
    assert.equal(contrib1.revision, 2);
    assert.equal(contrib1.workspace.goals[0].currentAmount, 15000);
    assert.equal(contrib1.workspace.transactions.length, 1);

    // Simulate mobile network drop & retry with identical mutationId
    const retry = runWorkspaceTransaction(
      (draft) =>
        applyWorkspaceMutation(draft, 'contribute_goal', {
          id: 'goal-1',
          amount: 15000,
          logTransaction: true,
          todayIso: '2026-12-08',
          txId: 'tx-goal-1',
        }),
      { clientId: 'device-a', mutationId: 'mut-contrib-1' }
    );

    assert.equal(retry.duplicate, true);
    assert.equal(retry.revision, 2);
    assert.equal(retry.workspace.goals[0].currentAmount, 15000);
    assert.equal(retry.workspace.transactions.length, 1);
  });
});

test('server-side cascading edit and delete keep linked goals and recurring bills synchronized', () => {
  withTempDataDir(() => {
    runWorkspaceTransaction((draft) =>
      applyWorkspaceMutation(draft, 'upsert_goal', {
        id: 'goal-trip',
        name: 'Goa Trip',
        targetAmount: 50000,
        currentAmount: 0,
        deadline: '2027-01-15',
      })
    );

    runWorkspaceTransaction((draft) =>
      applyWorkspaceMutation(draft, 'contribute_goal', {
        id: 'goal-trip',
        amount: 10000,
        logTransaction: true,
        todayIso: '2026-12-08',
        txId: 'tx-goal-trip-1',
      })
    );

    const edited = runWorkspaceTransaction((draft) =>
      applyWorkspaceMutation(draft, 'update_transaction', {
        id: 'tx-goal-trip-1',
        patch: { amount: 14000 },
      })
    );
    assert.equal(edited.workspace.goals[0].currentAmount, 14000);

    const deleted = runWorkspaceTransaction((draft) =>
      applyWorkspaceMutation(draft, 'delete_transaction', { id: 'tx-goal-trip-1' })
    );
    assert.equal(deleted.workspace.goals[0].currentAmount, 0);
    assert.equal(deleted.workspace.transactions.length, 0);
  });
});

test('invalid mutation payload throws 400 and preserves committed disk state', () => {
  withTempDataDir(() => {
    const before = readDb();
    assert.throws(
      () => {
        runWorkspaceTransaction((draft) =>
          applyWorkspaceMutation(draft, 'add_transaction', {
            title: 'Bad Entry',
            amount: -500,
            type: 'expense',
            categoryId: 'cat-food',
          })
        );
      },
      (err: unknown) => err instanceof WorkspaceMutationError && err.status === 400
    );
    const after = readDb();
    assert.equal(after.revision, before.revision);
    assert.equal(after.workspace.transactions.length, 0);
  });
});

test('readDb detects external on-disk ledger updates automatically without stale cache', () => {
  withTempDataDir((dir) => {
    const initial = readDb();
    assert.equal(initial.revision, 0);

    const dbFile = path.join(dir, 'alder-ledger.json');
    const raw = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
    raw.revision = 9;
    raw.workspace.profile.name = 'Synced From Disk';
    fs.writeFileSync(dbFile, JSON.stringify(raw, null, 2), 'utf8');

    const refreshed = readDb();
    assert.equal(refreshed.revision, 9);
    assert.equal(refreshed.workspace.profile.name, 'Synced From Disk');
  });
});

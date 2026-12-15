import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import {
  hydrateDbFromRemote,
  readDb,
  RemoteStoreError,
  resetDbCacheForTests,
  runDurableWorkspaceTransaction,
  subscribeWorkspaceUpdates,
} from './store.ts';
import { applyWorkspaceMutation } from './workspaceEngine.ts';

interface MockKvControl {
  url: string;
  token: string;
  failWrites: boolean;
  store: Map<string, string>;
  close: () => Promise<void>;
}

async function startMockUpstashServer(): Promise<MockKvControl> {
  const store = new Map<string, string>();
  const token = 'test-upstash-token-secret';
  const control: MockKvControl = {
    url: '',
    token,
    failWrites: false,
    store,
    close: async () => undefined,
  };

  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(chunk as Buffer));
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as string[];
        const [cmd, key, value] = body;
        if (cmd === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ result: store.get(key) ?? null }));
          return;
        }
        if (cmd === 'SET') {
          if (control.failWrites) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Simulated database write outage' }));
            return;
          }
          store.set(key, value);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ result: 'OK' }));
          return;
        }
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unsupported command' }));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Bad JSON' }));
      }
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as AddressInfo;
  control.url = `http://127.0.0.1:${addr.port}`;
  control.close = () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
    });

  return control;
}

test('remote KV persists writes across isolated containers, handles concurrent writes, and rolls back on DB failure', async () => {
  const kv = await startMockUpstashServer();
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'alder-kv-a-'));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'alder-kv-b-'));

  const prevDataDir = process.env.ALDER_DATA_DIR;
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  try {
    process.env.UPSTASH_REDIS_REST_URL = kv.url;
    process.env.UPSTASH_REDIS_REST_TOKEN = kv.token;
    process.env.ALDER_DATA_DIR = dirA;
    resetDbCacheForTests();

    // 1. Concurrent multi-device writes should serialize cleanly without losing either transaction
    const [outA, outB] = await Promise.all([
      runDurableWorkspaceTransaction(
        (draft) =>
          applyWorkspaceMutation(draft, 'add_transaction', {
            id: 'tx-device-a',
            title: 'Device A Market',
            amount: 1250,
            type: 'expense',
            categoryId: 'cat-groceries',
            date: '2026-05-01',
            paymentMethod: 'UPI',
          }),
        { username: 'charan', clientId: 'dev-a', mutationId: 'mut-a-1' }
      ),
      runDurableWorkspaceTransaction(
        (draft) =>
          applyWorkspaceMutation(draft, 'add_transaction', {
            id: 'tx-device-b',
            title: 'Device B Metro',
            amount: 890,
            type: 'expense',
            categoryId: 'cat-transport',
            date: '2026-05-01',
            paymentMethod: 'UPI',
          }),
        { username: 'charan', clientId: 'dev-b', mutationId: 'mut-b-1' }
      ),
    ]);

    assert.equal(outA.duplicate, false);
    assert.equal(outB.duplicate, false);
    assert.equal(outB.workspace.transactions.length, 2);

    // 2. Duplicate mutationId retry should be idempotent and never create duplicates
    const dupOut = await runDurableWorkspaceTransaction(
      (draft) =>
        applyWorkspaceMutation(draft, 'add_transaction', {
          id: 'tx-device-a',
          title: 'Device A Market',
          amount: 1250,
          type: 'expense',
          categoryId: 'cat-groceries',
          date: '2026-05-01',
          paymentMethod: 'UPI',
        }),
      { username: 'charan', clientId: 'dev-a', mutationId: 'mut-a-1' }
    );
    assert.equal(dupOut.duplicate, true);
    assert.equal(dupOut.workspace.transactions.length, 2);

    // 3. Simulate a brand-new serverless container / Vercel redeployment (fresh empty disk dirB)
    process.env.ALDER_DATA_DIR = dirB;
    resetDbCacheForTests();
    await hydrateDbFromRemote();
    const hydrated = readDb();
    assert.equal(hydrated.workspace.transactions.length, 2);
    const ids = hydrated.workspace.transactions.map((t) => t.id).sort();
    assert.deepEqual(ids, ['tx-device-a', 'tx-device-b']);

    // 4. Simulate remote DB outage: write must reject with 503, roll back local state, and NOT notify SSE
    kv.failWrites = true;
    let notified = false;
    const unsubscribe = subscribeWorkspaceUpdates(() => {
      notified = true;
    });

    await assert.rejects(
      () =>
        runDurableWorkspaceTransaction(
          (draft) =>
            applyWorkspaceMutation(draft, 'add_transaction', {
              id: 'tx-unconfirmed',
              title: 'Should Roll Back',
              amount: 400,
              type: 'expense',
              categoryId: 'cat-food',
              date: '2026-05-02',
              paymentMethod: 'Card',
            }),
          { username: 'charan', clientId: 'dev-b', mutationId: 'mut-fail-1' }
        ),
      (err: unknown) => err instanceof RemoteStoreError && err.status === 503
    );

    unsubscribe();
    assert.equal(notified, false, 'SSE must not fire when remote DB rejects the write');

    const afterRollback = readDb();
    assert.equal(afterRollback.workspace.transactions.length, 2);
    assert.equal(
      afterRollback.workspace.transactions.some((t) => t.id === 'tx-unconfirmed'),
      false
    );
  } finally {
    if (prevDataDir === undefined) delete process.env.ALDER_DATA_DIR;
    else process.env.ALDER_DATA_DIR = prevDataDir;
    if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    if (prevToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
    resetDbCacheForTests();
    await kv.close();
    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(dirB, { recursive: true, force: true });
  }
});

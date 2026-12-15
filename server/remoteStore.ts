export class RemoteStoreError extends Error {
  status: number;
  constructor(message: string, status = 503) {
    super(message);
    this.name = 'RemoteStoreError';
    this.status = status;
  }
}

interface RemoteKvConfig {
  url: string;
  token: string;
}

const REMOTE_LEDGER_KEY = 'alder:ledger:v1';
const REMOTE_TIMEOUT_MS = 8000;

function readRemoteKvConfig(): RemoteKvConfig | null {
  const rawUrl = (process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL ?? '').trim();
  const rawToken = (
    process.env.UPSTASH_REDIS_REST_TOKEN ??
    process.env.KV_REST_API_TOKEN ??
    ''
  ).trim();
  if (!rawUrl || !rawToken) return null;

  try {
    const parsed = new URL(rawUrl);
    const isLocalTestHost =
      parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalTestHost)) {
      return null;
    }
    return {
      url: rawUrl.replace(/\/+$/, ''),
      token: rawToken,
    };
  } catch {
    return null;
  }
}

export function isRemoteKvConfigured(): boolean {
  return readRemoteKvConfig() !== null;
}

async function execRedisCommand<T>(command: string[]): Promise<T> {
  const cfg = readRemoteKvConfig();
  if (!cfg) {
    throw new RemoteStoreError('Remote persistent database is not configured.', 503);
  }

  let res: Response;
  try {
    res = await fetch(cfg.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(REMOTE_TIMEOUT_MS),
    });
  } catch {
    throw new RemoteStoreError(
      'Unable to reach the persistent database. Please check your connection and retry.',
      503
    );
  }

  if (!res.ok) {
    throw new RemoteStoreError(
      `Persistent database rejected the request (HTTP ${res.status}).`,
      503
    );
  }

  let data: { result?: T; error?: string };
  try {
    data = (await res.json()) as { result?: T; error?: string };
  } catch {
    throw new RemoteStoreError('Persistent database returned an invalid response.', 503);
  }

  if (data.error) {
    throw new RemoteStoreError('Persistent database operation failed.', 503);
  }

  return data.result as T;
}

export async function fetchRemoteStateRaw(): Promise<string | null> {
  if (!isRemoteKvConfigured()) return null;
  const result = await execRedisCommand<string | null>(['GET', REMOTE_LEDGER_KEY]);
  return typeof result === 'string' && result.length > 0 ? result : null;
}

export async function writeRemoteStateRaw(serialized: string): Promise<void> {
  if (!isRemoteKvConfigured()) return;
  const result = await execRedisCommand<string>(['SET', REMOTE_LEDGER_KEY, serialized]);
  if (result !== 'OK') {
    throw new RemoteStoreError('Persistent database did not confirm the save.', 503);
  }
}

import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  createApp,
  createError,
  createRouter,
  defineEventHandler,
  getHeader,
  getQuery,
  readBody,
  setResponseHeader,
  setResponseStatus,
  toNodeListener,
} from 'h3';
import { due, type Plan } from '../server/lib/scheduler.ts';
import { getStore } from '../server/lib/store.ts';

const VALID_TOKEN = 'secret-scheduler-token';
const START = '2099-01-01T00:00';
const END = '2099-01-04T00:00';
const PLAN: Plan = {
  targets: [{ name: 'light', url: 'https://example.org/private-key' }],
  jobs: [
    { target: 'light', cronExpression: '0 0 * * #' },
    { target: 'light', cronExpression: '0 0 * * $' },
  ],
  reservations: [
    { type: 'silent', target: '*', start: START, end: '2099-01-02T00:00' },
    { type: 'spot', target: 'light', start: START },
    { type: 'spot', target: 'light', start: END },
  ],
};

// テスト専用の保存先とNitroの自動インポート関数を用意
const testDir = mkdtempSync(join(tmpdir(), 'integration-'));
const originalSchedulesPath = process.env.SCHEDULES_PATH;
process.env.SCHEDULES_PATH = testDir;

const globals = globalThis as Record<string, unknown>;
const savedGlobals = {
  defineEventHandler: globals.defineEventHandler,
  getHeader: globals.getHeader,
  getQuery: globals.getQuery,
  readBody: globals.readBody,
  setResponseHeader: globals.setResponseHeader,
  setResponseStatus: globals.setResponseStatus,
  createError: globals.createError,
  useRuntimeConfig: globals.useRuntimeConfig,
};

globals.defineEventHandler = defineEventHandler;
globals.getHeader = getHeader;
globals.getQuery = getQuery;
globals.readBody = readBody;
globals.setResponseHeader = setResponseHeader;
globals.setResponseStatus = setResponseStatus;
globals.createError = createError;

const { default: integrationAuth } = await import('../server/middleware/integration-auth.ts');
const { default: schedulesGet } = await import('../server/api/integrations/schedules.get.ts');
const { default: timelineGet } = await import('../server/api/integrations/timeline.get.ts');
const { default: spotPost } = await import('../server/api/integrations/spot.post.ts');
const { default: silentPost } = await import('../server/api/integrations/silent.post.ts');

test.after(() => {
  Object.assign(globals, savedGlobals);
  if (originalSchedulesPath === undefined) {
    delete process.env.SCHEDULES_PATH;
  } else {
    process.env.SCHEDULES_PATH = originalSchedulesPath;
  }
  rmSync(testDir, { recursive: true, force: true });
});

/**
 * 実際の認証ミドルウェアと外部連携APIを載せたテスト用HTTPサーバーを起動します。
 */
async function startServer(options: { token?: string; baseURL?: string; plan?: Plan } = {}) {
  const store = getStore();
  const plan = options.plan ?? PLAN;
  store.replace({ ...plan, revision: store.list().revision });

  const previousUseRuntimeConfig = globals.useRuntimeConfig;
  globals.useRuntimeConfig = () => ({
    integrationApiToken: options.token ?? VALID_TOKEN,
    app: { baseURL: options.baseURL ?? '/' },
  });

  const app = createApp();
  const router = createRouter();
  const prefix = (options.baseURL ?? '/').replace(/\/+$/, '');

  app.use(integrationAuth);
  router.get(`${prefix}/api/integrations/schedules`, schedulesGet);
  router.get(`${prefix}/api/integrations/timeline`, timelineGet);
  router.post(`${prefix}/api/integrations/spot`, spotPost);
  router.post(`${prefix}/api/integrations/silent`, silentPost);
  router.get(`${prefix}/api/schedules`, defineEventHandler(() => ({ ok: true })));
  app.use(router);

  const server = http.createServer(toNodeListener(app));
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  return {

    /**
     * テスト用サーバーへHTTPリクエストを送ります。
     */
    async request(path: string, init: RequestInit = {}) {
      const response = await fetch(`${baseUrl}${path}`, init);
      const raw = await response.text();

      return {
        status: response.status,
        raw,
        body: raw ? JSON.parse(raw) : null,
      };
    },

    /**
     * テスト用サーバーを終了します。
     */
    async close() {
      globals.useRuntimeConfig = previousUseRuntimeConfig;
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      });
    },
  };
}

test('トークン未設定時は500 NOT_CONFIGUREDを返し、認証不一致は401 UNAUTHORIZEDを返す', async () => {
  const unconfigured = await startServer({ token: '   ' });
  try {
    const res = await unconfigured.request('/api/integrations/schedules', {
      headers: { Authorization: `Bearer ${VALID_TOKEN}` },
    });
    assert.equal(res.status, 500);
    assert.deepEqual(res.body, { error: { code: 'NOT_CONFIGURED' } });
  } finally {
    await unconfigured.close();
  }

  const server = await startServer();
  try {
    for (const headers of [
      {},
      { Authorization: 'Bearer fake' },
      { Authorization: VALID_TOKEN },
    ]) {
      const res = await server.request('/api/integrations/schedules', { headers });
      assert.equal(res.status, 401);
      assert.deepEqual(res.body, { error: { code: 'UNAUTHORIZED' } });
    }

    const ok = await server.request('/api/integrations/schedules', {
      headers: { Authorization: `Bearer ${VALID_TOKEN}` },
    });
    assert.equal(ok.status, 200);
  } finally {
    await server.close();
  }
});

test('設定一覧からWebhookのURLを除外する', async () => {
  const server = await startServer();
  try {
    const res = await server.request('/api/integrations/schedules', {
      headers: { Authorization: `Bearer ${VALID_TOKEN}` },
    });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.targets, ['light']);
    assert.equal(res.raw.includes('private-key'), false);
  } finally {
    await server.close();
  }
});

test('タイムラインは休日と抑制、予約の重複を実行時の判定と同様に扱う', async () => {
  const server = await startServer();
  try {
    const res = await server.request(`/api/integrations/timeline?start=${encodeURIComponent(START)}&end=${encodeURIComponent(END)}`, {
      headers: { Authorization: `Bearer ${VALID_TOKEN}` },
    });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.events, [
      { target: 'light', time: START, type: 'spot' },
      { target: 'light', time: '2099-01-03T00:00', type: 'scheduled' },
      { target: 'light', time: END, type: 'scheduled' },
      { target: 'light', time: END, type: 'spot' },
    ]);
    for (const time of [START, '2099-01-02T00:00', '2099-01-03T00:00', END]) {
      assert.equal(
        due(PLAN, new Date(time + '+09:00')).length,
        res.body.events.filter((item: { time: string }) => item.time === time).length,
      );
    }
  } finally {
    await server.close();
  }
});

test('タイムラインの範囲を制限し、過去や31日超や逆転範囲を400 INVALID_INPUTで拒否する', async () => {
  const server = await startServer();
  try {
    for (const [start, end] of [
      ['2000-01-01T00:00', END],
      [START, '2099-02-02T00:00'],
      [END, START],
    ]) {
      const res = await server.request(
        `/api/integrations/timeline?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`,
        { headers: { Authorization: `Bearer ${VALID_TOKEN}` } },
      );
      assert.equal(res.status, 400);
      assert.deepEqual(res.body, { error: { code: 'INVALID_INPUT' } });
    }
  } finally {
    await server.close();
  }
});

test('予約・抑制の入力を検証し、不正入力は400 INVALID_INPUT、同一予約の二重登録は409 CONFLICTを返す', async () => {
  const basePlan: Plan = { targets: PLAN.targets, jobs: [], reservations: [] };
  const server = await startServer({ plan: basePlan });
  try {
    const authHeaders = {
      'Authorization': `Bearer ${VALID_TOKEN}`,
      'Content-Type': 'application/json',
    };

    // 不正なスポット予約
    for (const body of [
      '{broken',
      JSON.stringify({ target: 'light', start: START, url: 'https://example.org' }),
      JSON.stringify({ target: '*', start: START }),
    ]) {
      const res = await server.request('/api/integrations/spot', { method: 'POST', headers: authHeaders, body });
      assert.equal(res.status, 400);
      assert.deepEqual(res.body, { error: { code: 'INVALID_INPUT' } });
    }

    // 正常なスポット予約と同一予約の二重登録拒否
    const spot = { target: 'light', start: '2099-01-01T10:00' };
    const createdSpot = await server.request('/api/integrations/spot', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(spot),
    });
    assert.equal(createdSpot.status, 200);
    assert.deepEqual(createdSpot.body, { reservation: { type: 'spot', ...spot } });

    const dupSpot = await server.request('/api/integrations/spot', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(spot),
    });
    assert.equal(dupSpot.status, 409);
    assert.deepEqual(dupSpot.body, { error: { code: 'CONFLICT' } });

    // 不正な抑制
    const invalidSilent = await server.request('/api/integrations/silent', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ target: '*', start: END, end: START }),
    });
    assert.equal(invalidSilent.status, 400);
    assert.deepEqual(invalidSilent.body, { error: { code: 'INVALID_INPUT' } });

    // 正常な抑制と同一抑制の二重登録拒否
    const silent = { target: '*', start: '2099-01-01T10:00', end: '2099-01-01T10:30' };
    const createdSilent = await server.request('/api/integrations/silent', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(silent),
    });
    assert.equal(createdSilent.status, 200);
    assert.deepEqual(createdSilent.body, { reservation: { type: 'silent', ...silent } });

    const dupSilent = await server.request('/api/integrations/silent', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(silent),
    });
    assert.equal(dupSilent.status, 409);
    assert.deepEqual(dupSilent.body, { error: { code: 'CONFLICT' } });
  } finally {
    await server.close();
  }
});

test('サブディレクトリー配備でも連携API配下だけを認証対象にし、既存画面APIに影響しない', async () => {
  const server = await startServer({ baseURL: '/scheduler/' });
  try {
    const unauth = await server.request('/scheduler/api/integrations/schedules?x=1');
    assert.equal(unauth.status, 401);
    assert.deepEqual(unauth.body, { error: { code: 'UNAUTHORIZED' } });

    const auth = await server.request('/scheduler/api/integrations/schedules?x=1', {
      headers: { Authorization: `Bearer ${VALID_TOKEN}` },
    });
    assert.equal(auth.status, 200);

    const uiApi = await server.request('/scheduler/api/schedules');
    assert.equal(uiApi.status, 200);
    assert.deepEqual(uiApi.body, { ok: true });
  } finally {
    await server.close();
  }
});

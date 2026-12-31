import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Conflict, ScheduleStore } from '../server/lib/store.ts';
import { registerReservation, authorized, integrationPath, publicSchedules, upcoming, SPOT_INPUT, SILENT_INPUT } from '../server/lib/integration.ts';
import { due, type Plan } from '../server/lib/scheduler.ts';

const START = '2027-01-01T00:00';
const END = '2027-01-04T00:00';
const PLAN: Plan = {
  targets: [{ name: 'light', url: 'https://example.org/private-key' }],
  jobs: [
    { target: 'light', cronExpression: '0 0 * * #' },
    { target: 'light', cronExpression: '0 0 * * $' },
  ],
  reservations: [
    { type: 'silent', target: '*', start: START, end: '2027-01-02T00:00' },
    { type: 'spot', target: 'light', start: START },
    { type: 'spot', target: 'light', start: END },
  ],
};

test('トークン未設定・認証不一致を拒否する', () => {
  assert.equal(authorized(undefined, 'Bearer test'), false);
  assert.equal(authorized('test', undefined), false);
  assert.equal(authorized('test', 'Bearer fake'), false);
  assert.equal(authorized('test', 'Bearer test'), true);
});

test('設定一覧からWebhookのURLを除外する', () => {
  assert.deepEqual(publicSchedules(PLAN).targets, ['light']);
  assert.equal(JSON.stringify(publicSchedules(PLAN)).includes('private-key'), false);
});

test('タイムラインは休日と抑制、予約の重複を実行時の判定と同様に扱う', () => {
  const { events } = upcoming(PLAN, { start: START, end: END }, new Date('2026-12-31T23:00+09:00'));
  assert.deepEqual(events, [
    { target: 'light', time: START, type: 'spot' },
    { target: 'light', time: '2027-01-03T00:00', type: 'scheduled' },
    { target: 'light', time: END, type: 'scheduled' },
    { target: 'light', time: END, type: 'spot' },
  ]);
  for (const time of [START, '2027-01-02T00:00', '2027-01-03T00:00', END]) {
    assert.equal(due(PLAN, new Date(time + '+09:00')).length, events.filter((item) => item.time === time).length);
  }
});

test('範囲を制限し、過去は予定とみなさない', () => {
  const now = new Date('2026-12-31T23:00+09:00');
  assert.throws(() => upcoming(PLAN, { start: '2026-12-31T22:00', end: END }, now));
  assert.throws(() => upcoming(PLAN, { start: START, end: '2027-02-02T00:00' }, now));
  assert.throws(() => upcoming(PLAN, { start: END, end: START }, now));
});

test('予約入力は実行先とJSTの分単位日時に限定する', () => {
  assert.equal(SPOT_INPUT.safeParse({ target: 'light', start: START, url: 'https://example.org' }).success, false);
  assert.equal(SPOT_INPUT.safeParse({ target: '*', start: START }).success, false);
  assert.equal(SPOT_INPUT.safeParse({ target: 'light', start: START }).success, true);
  assert.equal(SILENT_INPUT.safeParse({ target: '*', start: START, end: END }).success, true);
  assert.equal(SILENT_INPUT.safeParse({ target: '*', start: END, end: START }).success, false);
});

test('連携API配下だけを認証対象にする', () => {
  assert.equal(integrationPath('/api/integrations/v1/schedules?x=1', '/'), true);
  assert.equal(integrationPath('/scheduler/api/integrations/v1/spot', '/scheduler/'), true);
  assert.equal(integrationPath('/api/integrations/v1/timeline', '/scheduler/'), true);
  assert.equal(integrationPath('/scheduler/api/integrations/v10/spot', '/scheduler/'), false);
  assert.equal(integrationPath('/api/schedules', '/'), false);
});

const RESERVATIONS = [
  { type: 'spot', target: 'light', start: '2099-01-01T10:00' },
  { type: 'silent', target: '*', start: '2099-01-01T10:00', end: '2099-01-01T10:30' },
] as const;

for (const item of RESERVATIONS) {
  test(`連携APIの同一予約を二重登録しない（${item.type}）`, (t) => {
    const directory = mkdtempSync(join(tmpdir(), 'integration-'));
    t.after(() => rmSync(directory, { recursive: true }));

    const store = new ScheduleStore(directory);
    store.replace({ ...store.list(), targets: PLAN.targets });
    registerReservation(store, item);

    assert.throws(() => registerReservation(store, item), Conflict);
    assert.deepEqual(new ScheduleStore(directory).list().reservations, [item]);
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { preview, due, parsePlan } from '../server/lib/scheduler.ts';

const NOW = new Date('2026-12-31T23:59:58+09:00');
const LIGHT = { name: 'light', url: 'https://example.org/light' };
const JOB = { target: 'light', cronExpression: '0 0 * * *' };
const PLAN = { targets: [LIGHT], jobs: [JOB], reservations: [] };
const SILENT = { type: 'silent' as const, target: '*', start: '2027-01-01T00:00', end: '2027-01-02T00:00' };
const SPOT = { type: 'spot' as const, target: 'light', start: SILENT.start };

test('年始の祝日と週末を日本時間で判定し、次の実行日時を返す', () => {
  for (const [day, date] of [
    ['#', '04'],
    ['$', '01'],
    ['*@', '02'],
  ] as const) {
    const times = preview({ ...JOB, cronExpression: '0 0 * * ' + day }, [], NOW);
    assert.equal(times.length, 5);
    assert.equal(times[0], '2027-01-' + date + 'T00:00');
  }
});

test('抑制終了の分を含めて定期実行を止め、臨時予約だけを実行する', () => {
  const plan = { ...PLAN, reservations: [SILENT, SPOT] };

  // 抑制中の臨時予約と終了後の定期実行
  assert.equal(preview(JOB, plan.reservations, NOW)[0], '2027-01-03T00:00');
  assert.deepEqual(due(plan, new Date('2027-01-01T00:00:01+09:00')), [LIGHT]);
  assert.deepEqual(due(plan, new Date('2027-01-01T00:01:00+09:00')), []);
  assert.deepEqual(due(plan, new Date('2027-01-02T00:00:00+09:00')), []);
  assert.deepEqual(due(plan, new Date('2027-01-03T00:00:00+09:00')), [LIGHT]);
});

test('不正な設定を拒否する', () => {
  for (const changes of [
    { targets: [LIGHT, LIGHT] },
    { targets: [] },
    { targets: [{ ...LIGHT, url: 'file:///tmp' }] },
    { jobs: [{ ...JOB, cronExpression: '60 * * * *' }] },
    { reservations: [{ ...SPOT, target: '*' }] },
    { reservations: [{ ...SILENT, end: SILENT.start }] },
    { reservations: [{ ...SPOT, start: '2027-02-30T12:00' }] },
  ]) {
    assert.throws(() => parsePlan({ ...PLAN, ...changes }));
  }
});

test('URLの形式が壊れていても入力エラーとして扱う', () => {
  assert.throws(() => parsePlan({ ...PLAN, targets: [{ ...LIGHT, url: 'http://' }] }), { name: 'ZodError' });
});

test('曜日と祝日除外を組み合わせ、指定月と分間隔を維持する', () => {
  const job = { ...JOB, cronExpression: '*/15 10 * 0,1 1-5@' };
  const times = preview(job, [], NOW);

  // 表示した日時と実際の実行判定を照合
  assert.equal(times[0], '2027-01-04T10:00');
  assert.equal(times[1], '2027-01-04T10:15');
  for (const time of times) {
    assert.deepEqual(due({ ...PLAN, jobs: [job] }, new Date(time + ':00+09:00')), [LIGHT]);
  }
});

test('cron 式の欄が足りない場合は、必要な項目を日本語で案内する', () => {
  assert.throws(() => preview({ ...JOB, cronExpression: '30 10' }, [], NOW), /分、時、日、月、曜日/);
});

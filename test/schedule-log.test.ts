import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { due, preview } from '../server/lib/scheduler.ts';
import { ScheduleStore, scheduleFile } from '../server/lib/store.ts';

const TARGET = { name: '照明', url: 'https://example.org/private-action?token=secret' };
const JOB = { target: TARGET.name, cronExpression: '30 6 * * #' };
const PLAN = { targets: [TARGET], jobs: [JOB], reservations: [] };

/**
 * テスト中のサーバーログを読み取ります。
 */
function capture(t: TestContext) {
  const output: string[] = [];
  t.mock.method(console, 'info', (...values: unknown[]) => output.push(values.join(' ')));

  return output;
}

/**
 * 設定ファイルの保存先をテストごとに用意します。
 */
function directory(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'schedule-log-'));
  t.after(() => rmSync(dir, { recursive: true }));

  return dir;
}

test('起動時に読み込んだ実行先、定期実行、停止中の設定と期限内の予約を記録する', (t) => {
  const dir = directory(t);
  const logs = capture(t);
  writeFileSync(scheduleFile(dir), JSON.stringify({
    targets: [TARGET, { name: '予備', url: 'https://example.org/extra' }],
    jobs: [JOB, { target: TARGET.name, cronExpression: '' }],
    reservations: [
      { type: 'spot', target: TARGET.name, start: '2001-01-01T00:00' },
      { type: 'spot', target: TARGET.name, start: '2099-01-01T07:00' },
      { type: 'silent', target: '*', start: '2099-01-02T00:00', end: '2099-01-03T00:00' },
    ],
  }));

  const store = new ScheduleStore(dir);
  const text = logs.join('\n');
  assert.match(text, /読み込み/);
  assert.match(text, /予備/);
  assert.match(text, /ジョブ#1 \[照明\] 30 6 \* \* #/);
  assert.match(text, /スケジュールなし/);
  assert.match(text, /スポット予約#1 \[照明\] 2099-01-01T07:00/);
  assert.match(text, /サイレント予約#1 \[\*\] 2099-01-02T00:00.*2099-01-03T00:00/);
  assert.doesNotMatch(text, /2001|private-action|secret/);

  // 一覧表示や定期的な参照では再出力しない
  logs.length = 0;
  store.list();
  assert.equal(logs.length, 0);
});

test('初期状態と設定変更、臨時予約、抑制の保存後にそれぞれ現在の全設定を記録する', (t) => {
  const logs = capture(t);
  const store = new ScheduleStore(directory(t));
  assert.match(logs.join('\n'), /ジョブ0件/);

  // 設定変更
  logs.length = 0;
  const before = store.list();
  store.replace({ ...before, ...PLAN });
  assert.match(logs.join('\n'), /更新/);
  assert.match(logs.join('\n'), /30 6 \* \* #/);

  // 臨時予約と抑制の追加
  logs.length = 0;
  store.reserve('spot', { target: TARGET.name, start: '2099-01-01T12:00' });
  assert.match(logs.join('\n'), /スポット予約/);
  logs.length = 0;
  store.reserve('silent', { target: '*', start: '2099-01-02T12:00', end: '2099-01-03T12:00' });
  const text = logs.join('\n');
  assert.match(text, /30 6 \* \* #/);
  assert.match(text, /スポット予約/);
  assert.match(text, /サイレント予約/);
  assert.doesNotMatch(text, /private-action|secret/);

  // 更新の競合では変更済みと記録しない
  logs.length = 0;
  assert.throws(() => store.replace(before));
  assert.equal(logs.length, 0);
});

test('ファイルの書き込みに失敗したときは更新ログを出さない', (t) => {
  const dir = directory(t);
  const store = new ScheduleStore(dir);
  const logs = capture(t);
  mkdirSync(scheduleFile(dir));

  assert.throws(() => store.replace({ ...store.list(), ...PLAN }));
  assert.equal(logs.length, 0);
});

test('プレビューと実行時刻以外は無出力で、実行時にはトリガーとスキップ理由を区別する', (t) => {
  const logs = capture(t);
  const now = new Date('2027-01-01T06:30:00+09:00');
  preview(JOB, [], now);
  due(PLAN, new Date('2027-01-01T06:31:00+09:00'));
  assert.equal(logs.length, 0);

  // 祝日の定期実行と臨時予約
  due({ ...PLAN, reservations: [{ type: 'spot', target: TARGET.name, start: '2027-01-01T06:30' }] }, now);
  assert.match(logs.join('\n'), /ジョブ#1 \[照明\] スキップ \(平日制約\)/);
  assert.match(logs.join('\n'), /スポット予約#1 \[照明\] トリガー/);

  // 平日の定期実行と抑制
  const weekday = new Date('2027-01-04T06:30:00+09:00');
  due(PLAN, weekday);
  assert.match(logs.join('\n'), /ジョブ#1 \[照明\] トリガー/);
  due({ ...PLAN, reservations: [{ type: 'silent', target: '*', start: '2027-01-04T06:00', end: '2027-01-04T07:00' }] }, weekday);
  assert.match(logs.join('\n'), /スキップ \(サイレント予約\)/);
});

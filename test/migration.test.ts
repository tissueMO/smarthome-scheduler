import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ScheduleStore } from '../server/lib/store.ts';
import { due } from '../server/lib/scheduler.ts';
import { migrate } from '../scripts/migrate.ts';

const LIGHT = { name: 'light', url: 'https://example.org/light' };
const OLD = {
  jobs: [{ title: '照明', url: 'https://example.org/on', cronExpression: '30 6 * * #' }],
  reservations: [
    { type: 'spot', options: { target: '照明', start: '2099-01-01T10:00:00', end: '2099-01-01T10:01:00' } },
    { type: 'silent', options: { target: '*', start: '2099-01-02T10:00', end: '2099-01-02T11:00' } },
  ],
};
const NEW = {
  targets: [{ name: '照明', url: 'https://example.org/on' }],
  jobs: [{ target: '照明', cronExpression: '30 6 * * #' }],
  reservations: [
    { type: 'spot', target: '照明', start: '2099-01-01T10:00' },
    { type: 'silent', target: '*', start: '2099-01-02T10:00', end: '2099-01-02T11:00' },
  ],
};

/**
 * テストごとに設定の保存先を分けます。
 */
function files(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'migration-'));
  t.after(() => rmSync(dir, { recursive: true }));

  return { dir, old: join(dir, 'schedules.json'), current: join(dir, 'schedules.v2.json') };
}

test('初回起動で旧ファイルを保持して移行し、更新後の再起動では再移行しない', (t) => {
  const { dir, old, current } = files(t);

  // 初回移行と変換結果の確認
  const original = JSON.stringify(OLD, null, 2);
  writeFileSync(old, original);
  migrate(dir);

  assert.deepEqual(JSON.parse(readFileSync(current, 'utf8')), NEW);

  // 移行後の更新を再起動しても保持
  const store = new ScheduleStore(dir);
  const saved = store.replace({ ...store.list(), jobs: [] });
  migrate(dir);

  assert.deepEqual(new ScheduleStore(dir).list(), saved);
  assert.equal(readFileSync(old, 'utf8'), original);
});

test('アプリ単独では旧ファイルを読まず、新しいファイルだけに保存する', (t) => {
  const { dir, old, current } = files(t);
  writeFileSync(old, JSON.stringify(OLD));
  const store = new ScheduleStore(dir);
  assert.deepEqual(store.list().jobs, []);

  store.replace({ ...store.list(), ...NEW });

  assert.deepEqual(JSON.parse(readFileSync(current, 'utf8')), NEW);
  assert.equal(readFileSync(old, 'utf8'), JSON.stringify(OLD));
});

test('旧ファイル名で保存済みの新形式も引き継ぐ', (t) => {
  const { dir, old, current } = files(t);
  writeFileSync(old, JSON.stringify(NEW));
  migrate(dir);

  assert.deepEqual(JSON.parse(readFileSync(current, 'utf8')), NEW);
});

test('新規環境では移行せず、最初の保存で新ファイルを作る', (t) => {
  const { dir, old, current } = files(t);
  migrate(dir);

  assert.equal(existsSync(current), false);

  // 初回保存で現行ファイルだけを作成
  const store = new ScheduleStore(dir);

  store.replace({ ...store.list(), ...NEW });

  assert.equal(existsSync(old), false);
  assert.equal(existsSync(current), true);
});

test('不正な旧データなら新ファイルを作らず、修正後に再試行できる', (t) => {
  const { dir, old, current } = files(t);

  // 構文エラー、名前の重複、参照先の欠落
  for (const text of [
    '{',
    JSON.stringify({ ...OLD, jobs: [...OLD.jobs, { ...OLD.jobs[0], url: 'https://example.org/off' }] }),
    JSON.stringify({ ...OLD, jobs: [] }),
  ]) {
    writeFileSync(old, text);
    assert.throws(() => migrate(dir));
    assert.equal(existsSync(current), false);
    assert.equal(readFileSync(old, 'utf8'), text);
  }

  // 修正後の再試行
  writeFileSync(old, JSON.stringify(OLD));
  migrate(dir);

  assert.deepEqual(JSON.parse(readFileSync(current, 'utf8')), NEW);
});

test('新ファイルが旧形式なら読み込みに失敗し、旧ファイルで上書きしない', (t) => {
  const { dir, old, current } = files(t);
  writeFileSync(old, JSON.stringify(OLD));
  writeFileSync(current, JSON.stringify(OLD));
  migrate(dir);

  assert.throws(() => new ScheduleStore(dir));
  assert.equal(readFileSync(current, 'utf8'), JSON.stringify(OLD));
});

test('旧設定の名前と月番号、定期実行なしの対象を引き継ぐ', (t) => {
  const { dir, old, current } = files(t);
  writeFileSync(
    old,
    JSON.stringify({
      jobs: [
        { title: 'light', url: LIGHT.url, cronExpression: '0 0 1 0 *' },
        { title: 'other', url: LIGHT.url, cronExpression: '' },
      ],
      reservations: [
        {
          type: 'spot',
          options: { target: 'other', start: '2027-01-01T00:00:00', end: '2027-01-01T00:01:00' },
        },
      ],
    }),
  );
  migrate(dir);
  const plan = JSON.parse(readFileSync(current, 'utf8'));
  assert.deepEqual(due(plan, new Date('2027-01-01T00:00:00+09:00')), [LIGHT, { ...LIGHT, name: 'other' }]);
});

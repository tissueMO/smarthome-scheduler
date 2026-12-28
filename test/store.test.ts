import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ScheduleStore } from '../server/lib/store.ts';

test('一覧、設定変更、臨時予約と抑制を保存し、古い一覧からの上書きを防ぐ', (t) => {
  // テスト専用の保存先
  const dir = mkdtempSync(join(tmpdir(), 'plan-'));
  t.after(() => rmSync(dir, { recursive: true }));

  // マスターと臨時設定の登録
  const store = new ScheduleStore(dir);
  const before = store.list();
  const saved = store.replace({ ...before, targets: [{ name: 'light', url: 'https://example.org/' }] });
  const spot = { target: 'light', start: '2099-01-01T10:00' };
  store.reserve('spot', spot);
  store.reserve('silent', { ...spot, end: '2099-01-01T11:00' });

  // 競合と不正な予約の拒否
  assert.throws(() => store.replace(saved));
  assert.throws(() => store.reserve('spot', { ...spot, target: 'missing' }));
  assert.throws(() => store.reserve('spot', { ...spot, start: '2000-01-01T00:00' }));

  // 再起動後の設定を確認
  assert.equal(store.list().reservations.length, 2);
  assert.deepEqual(new ScheduleStore(dir).list(), store.list());
});

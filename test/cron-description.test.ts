import assert from 'node:assert/strict';
import test from 'node:test';
import { describeCron } from '../app/utils/schedules.ts';

test('定期実行を時刻と休日条件で説明する', () => {
  assert.equal(describeCron('30 10 * * #'), '平日 10:30');
  assert.equal(describeCron('0 9 * * $'), '土日祝 09:00');
  assert.equal(describeCron('0 7 * * 1-5@'), '月〜金（祝日を除く） 07:00');
  assert.equal(describeCron('0 9 * * 1-5'), '月〜金 09:00');
  assert.equal(describeCron(''), '定期実行なし');
});

test('月番号、日と曜日のいずれかに一致する条件、時間帯と間隔を説明する', () => {
  assert.equal(describeCron('0 8 1 0,11 *'), '1月・12月の1日 08:00');
  assert.equal(describeCron('0 8 1 * 1'), '毎月1日 または 月曜 08:00');
  assert.equal(describeCron('*/15 9-17 * * *'), '毎日 9〜17時台に15分ごと');
  assert.equal(describeCron('0 7,19 * * *'), '毎日 07:00・19:00');
  assert.equal(describeCron('* * * * *'), '毎日 毎分');
});

test('日曜の重複を避け、月末や一定間隔の実行を簡潔に説明する', () => {
  assert.equal(describeCron('0 9 * * 5-7'), '金〜日 09:00');
  assert.equal(describeCron('0 9 L * *'), '月末 09:00');
  assert.equal(describeCron('0 */2 * * *'), '毎日 00:00から2時間ごと');
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { sortedJobs, sortedReservations, sortedTargets } from '../app/utils/schedules.ts';

const JOBS = [
  { target: 'あかり', cronExpression: '' },
  { target: 'えあこん', cronExpression: '45,5 19,7 * * $' },
  { target: 'かぎ', cronExpression: '0 8-18/2 * * #' },
  { target: 'おんど', cronExpression: '*/15 * * * *' },
  { target: 'いす', cronExpression: '5 7 1 0 *' },
];

test('初期表示は日付や曜日によらず最初の時刻順で、同時刻は名前順、停止中は末尾', () => {
  assert.deepEqual(
    sortedJobs(JOBS).map((job) => job.target),
    ['おんど', 'いす', 'えあこん', 'かぎ', 'あかり'],
  );
});

test('名前順は停止中も含めた実行先名で並べる', () => {
  assert.deepEqual(
    sortedJobs(JOBS, 'name').map((job) => job.target),
    ['あかり', 'いす', 'えあこん', 'おんど', 'かぎ'],
  );
});

test('予約と抑制は種別にかかわらず開始日時の早い順で表示する', () => {
  const rows = sortedReservations([
    { type: 'spot', target: 'あ', start: '2027-01-01T00:00' },
    { type: 'silent', target: 'い', start: '2026-12-31T23:30', end: '2027-01-02T00:00' },
    { type: 'spot', target: 'う', start: '2026-12-31T09:00' },
  ]);
  assert.deepEqual(
    rows.map((row) => row.target),
    ['う', 'い', 'あ'],
  );
});

test('マスターはURLにかかわらず名前順で表示する', () => {
  const rows = sortedTargets([
    { name: 'かぎ', url: 'https://example.org/a' },
    { name: 'あかり', url: 'https://example.org/b' },
  ]);
  assert.deepEqual(
    rows.map((row) => row.name),
    ['あかり', 'かぎ'],
  );
});

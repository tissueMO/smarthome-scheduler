import { existsSync, linkSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import { InvalidPlan, parsePlan, type Plan } from '../server/lib/scheduler.ts';
import { scheduleFile } from '../server/lib/store.ts';

const LEGACY_TIME = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d(:00)?$/);

/**
 * 旧ファイルだけがある場合に、検証済みの設定を別名で作成します。
 */
export function migrate(directory: string) {
  // 移行済みの設定と新規環境は対象外
  const current = scheduleFile(directory);
  const old = join(directory, 'schedules.json');
  if (existsSync(current) || !existsSync(old)) {
    return;
  }

  // 変換に失敗した場合はどちらのファイルも変更しない
  const plan = convert(JSON.parse(readFileSync(old, 'utf8')));

  // 書き込みが完了したファイルだけを公開し、既存の設定は上書きしない
  const temp = current + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temp, JSON.stringify(plan), { flag: 'wx', mode: 0o600, flush: true });
    linkSync(temp, current);
  } finally {
    if (existsSync(temp)) {
      unlinkSync(temp);
    }
  }
  console.info('スケジュール設定を新形式に移行しました。');
}

/**
 * 旧設定ではジョブ名を実行先の名前として取り込みます。
 */
function convert(input: unknown): Plan {
  if (!input || typeof input !== 'object' || 'targets' in input) {
    return parsePlan(input);
  }

  // ジョブごとに送信先を持つ設定の検証
  const legacy = z
    .object({
      jobs: z.array(z.object({ title: z.string().trim(), url: z.string(), cronExpression: z.string() })),
      reservations: z.array(
        z.object({
          type: z.enum(['spot', 'silent']),
          options: z.object({ target: z.string(), start: LEGACY_TIME, end: LEGACY_TIME }),
        }),
      ),
    })
    .parse(input);

  // 同じ名前の実行先を集約
  const targets = new Map<string, string>();
  for (const job of legacy.jobs) {
    if (targets.has(job.title) && targets.get(job.title) !== job.url) {
      throw new InvalidPlan('同名のジョブに異なるURLがあります。');
    }
    targets.set(job.title, job.url);
  }

  // 名前による参照へ変換し、保存前に整合性を確認
  return parsePlan({
    targets: Array.from(targets, ([name, url]) => ({ name, url })),
    jobs: legacy.jobs.map((job) => ({ target: job.title, cronExpression: job.cronExpression })),
    reservations: legacy.reservations.map(({ type, options }) => ({
      type,
      target: options.target,
      start: options.start.slice(0, 16),
      ...(type === 'silent' ? { end: options.end.slice(0, 16) } : {}),
    })),
  });
}

// コマンドとして起動した場合だけ保存先を移行
if (import.meta.main) {
  migrate(process.env.SCHEDULES_PATH || '.data');
}

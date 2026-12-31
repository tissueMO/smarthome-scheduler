import { InvalidPlan, parseCron, ZONE } from '../../shared/cron.ts';
import holiday from '@holiday-jp/holiday_jp';
import { DateTime } from 'luxon';
import { z } from 'zod';

export { InvalidPlan };
const FORMAT = 'yyyy-MM-dd\'T\'HH:mm';

// 実行先の名前と日時の共通制約
export const NAME = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine((name) => name !== '*');
export const MINUTE = z.iso.datetime({ local: true, precision: -1 }).refine((value) => value.length === 16);

// マスターと定期実行
const TARGET = z.strictObject({
  name: NAME,
  url: z.url({ protocol: /^https?$/ }).refine((value) => {
    const url = URL.parse(value);

    return url && !url.username && !url.password;
  }),
});
const JOB = z.strictObject({ target: NAME, cronExpression: z.string().trim().max(200) });

// 予約と抑制
const SPOT = z.strictObject({ type: z.literal('spot'), target: NAME, start: MINUTE });
const SILENT = z
  .strictObject({
    type: z.literal('silent'),
    target: z.union([NAME, z.literal('*')]),
    start: MINUTE,
    end: MINUTE,
  })
  .refine((item) => item.start < item.end);
const RESERVATION = z.discriminatedUnion('type', [SPOT, SILENT]);

// 設定全体とプレビューの入力
const PLAN = z.strictObject({
  targets: z.array(TARGET),
  jobs: z.array(JOB),
  reservations: z.array(RESERVATION),
});
export const PREVIEW = z.strictObject({ job: JOB, reservations: z.array(RESERVATION) });
export type Plan = z.infer<typeof PLAN>;
export type Job = z.infer<typeof JOB>;
export type Reservation = z.infer<typeof RESERVATION>;

/**
 * 保存前に名前の重複、参照先、実行条件を確認します。
 */
export function parsePlan(input: unknown): Plan {
  const plan = PLAN.parse(input);

  // 実行先の一意性と参照整合性
  const names = new Set(plan.targets.map((target) => target.name));
  if (names.size !== plan.targets.length) {
    throw new InvalidPlan('同じ名前の実行先がすでにあります。');
  }

  // 削除済みの実行先への参照を検出
  for (const item of [...plan.jobs, ...plan.reservations]) {
    if (item.target !== '*' && !names.has(item.target)) {
      throw new InvalidPlan(
        '実行先が登録されていません。実行先を削除するには、先に関連するスケジュール、予約、抑制を削除してください。',
      );
    }
  }

  // 保存前に全件の実行条件を検証
  for (const job of plan.jobs) {
    if (job.cronExpression) {
      parseCron(job.cronExpression);
    }
  }

  // 予約と抑制を開始日時順に統一
  plan.reservations.sort((a, b) => a.start.localeCompare(b.start));

  return plan;
}

/**
 * 日本時間の現在の分を返します。
 */
export function minute(now: Date) {
  return DateTime.fromJSDate(now, { zone: ZONE }).toFormat(FORMAT);
}

/**
 * 抑制期間と休日条件を考慮して次の定期実行を求めます。
 */
export function preview(job: Job, reservations: Reservation[], now: Date) {
  if (!job.cronExpression) {
    return [];
  }

  // 実行候補の探索範囲を制限
  const cron = parseCron(job.cronExpression, now);
  const times: string[] = [];
  for (let attempt = 0; attempt < 400 && times.length < 5; attempt++) {
    if (!cron.hasNext()) {
      break;
    }

    // 抑制中や対象外の日は期間の終わりまで進める
    const date = DateTime.fromJSDate(cron.next().toDate(), { zone: ZONE });
    const skip = skipReason(job, reservations, date);
    if (skip) {
      cron.reset(skip.until.toJSDate());
    } else {
      times.push(date.toFormat(FORMAT));
    }
  }

  // 一致する日時がない場合の入力案内
  if (!times.length) {
    throw new InvalidPlan('条件に合う実行日が見つかりません。日付や曜日を確認してください。');
  }

  return times;
}

/**
 * 指定期間内の実行予定を、実行時と同じ条件で求めます。
 */
export function timeline(plan: Plan, start: string, end: string) {
  const range = z.strictObject({ start: MINUTE, end: MINUTE }).parse({ start, end });
  const first = DateTime.fromISO(range.start, { zone: ZONE });
  const last = DateTime.fromISO(range.end, { zone: ZONE });
  if (last < first || last.diff(first, 'days').days > 31) {
    throw new InvalidPlan('31日以内の期間を指定してください。');
  }

  const events: { target: string; time: string; type: 'scheduled' | 'spot' }[] = [];
  for (const job of plan.jobs) {
    if (!job.cronExpression) {
      continue;
    }

    const cron = parseCron(job.cronExpression, first.minus({ minutes: 1 }).toJSDate());
    while (cron.hasNext()) {
      const time = DateTime.fromJSDate(cron.next().toDate(), { zone: ZONE });
      if (time > last) {
        break;
      }

      const skip = skipReason(job, plan.reservations, time);
      if (skip) {
        cron.reset(skip.until.toJSDate());
      } else {
        events.push({ target: job.target, time: time.toFormat(FORMAT), type: 'scheduled' });
      }
      if (events.length > 2000) {
        throw new InvalidPlan('実行予定が多すぎます。対象期間を短くしてください。');
      }
    }
  }

  for (const item of plan.reservations) {
    if (item.type === 'spot' && start <= item.start && item.start <= end) {
      events.push({ target: item.target, time: item.start, type: 'spot' });
    }
  }
  if (events.length > 2000) {
    throw new InvalidPlan('実行予定が多すぎます。対象期間を短くしてください。');
  }

  return events.sort((a, b) => a.time.localeCompare(b.time));
}

/**
 * 現在の分に実行する定期ジョブと予約の送信先を返します。
 */
export function due(plan: Plan, now: Date) {
  const date = DateTime.fromJSDate(now, { zone: ZONE }).startOf('minute');

  // 定期実行の判定
  const names: string[] = [];
  for (const [index, job] of plan.jobs.entries()) {
    if (!job.cronExpression || !parseCron(job.cronExpression).includesDate(date.toJSDate())) {
      continue;
    }

    const label = `ジョブ#${index + 1} [${logName(job.target)}]`;
    const skip = skipReason(job, plan.reservations, date);
    if (skip) {
      console.info(`${label} スキップ (${skip.reason})`);
    } else {
      console.info(`${label} トリガー`);
      names.push(job.target);
    }
  }

  // 予約は抑制の対象外
  const spots = plan.reservations.filter((item) => item.type === 'spot');
  for (const [index, item] of spots.entries()) {
    if (item.start === date.toFormat(FORMAT)) {
      console.info(`スポット予約#${index + 1} [${logName(item.target)}] トリガー`);
      names.push(item.target);
    }
  }

  // 実行時点のマスターから送信先を解決
  const targets = new Map(plan.targets.map((target) => [target.name, target]));

  return names.map((name) => targets.get(name)!);
}

/**
 * 入力に含まれる改行をエスケープしてログの行を保ちます。
 */
export function logName(value: string) {
  return JSON.stringify(value).slice(1, -1);
}

/**
 * 実行を見送る理由と、次の候補を探し始める日時を返します。
 */
function skipReason(job: Job, reservations: Reservation[], date: DateTime) {
  // 対象別と全体の抑制期間を確認
  const time = date.toFormat(FORMAT);
  for (const item of reservations) {
    if (
      item.type === 'silent'
      && (item.target === '*' || item.target === job.target)
      && item.start <= time
      && time <= item.end
    ) {
      return { reason: 'サイレント予約', until: DateTime.fromISO(item.end, { zone: ZONE }) };
    }
  }

  // 日本の祝日と週末の判定
  const publicHoliday = holiday.isHoliday(time.slice(0, 10));
  const holidayDay = date.weekday >= 6 || publicHoliday;
  const rule = job.cronExpression;
  let reason: string;
  if (rule.endsWith('$') && !holidayDay) {
    reason = '土日祝制約';
  } else if (rule.endsWith('#') && holidayDay) {
    reason = '平日制約';
  } else if (rule.includes('@') && publicHoliday) {
    reason = '非祝日制約';
  } else {
    return;
  }

  return { reason, until: date.endOf('day').startOf('minute') };
}

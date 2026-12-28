import type { Job, Plan, Reservation } from '../../server/lib/scheduler';
import { parseCron } from '../../shared/cron.ts';

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土', '日'];
const NAMES = new Intl.Collator('ja', { numeric: true });

export type JobOrder = 'time' | 'name';

/**
 * 実行日には依存せず、各式の最初の時刻または実行先名で並べます。
 */
export function sortedJobs(jobs: Job[], order: JobOrder = 'time') {
  // 編集と削除には保存時の位置を使う
  const rows = jobs.map((job, index) => {
    const fields = job.cronExpression ? parseCron(job.cronExpression).fields : undefined;
    const first = fields ? fields.hour.values[0]! * 60 + fields.minute.values[0]! : Infinity;

    return { ...job, index, first, description: describeCron(job.cronExpression, fields) };
  });

  // 時刻が同じ場合も名前順で表示
  return rows.sort((a, b) => {
    if (order === 'time' && a.first !== b.first) {
      return a.first - b.first;
    }

    return NAMES.compare(a.target, b.target);
  });
}

/**
 * 予約と抑制を開始日時の早い順に並べます。
 */
export function sortedReservations(reservations: Reservation[]) {
  return reservations
    .map((item, index) => ({ ...item, index }))
    .sort((a, b) => a.start.localeCompare(b.start));
}

/**
 * マスターを実行先の名前で並べます。
 */
export function sortedTargets(targets: Plan['targets']) {
  return targets
    .map((item, index) => ({ ...item, index }))
    .sort((a, b) => NAMES.compare(a.name, b.name));
}

/**
 * 保存済みの定期実行を、実行日と時刻に分けて説明します。
 */
export function describeCron(
  expression: string,
  fields = expression ? parseCron(expression).fields : undefined,
) {
  if (!fields) {
    return '定期実行なし';
  }

  const { month, dayOfMonth, dayOfWeek, hour, minute } = fields;

  // 日と曜日の両方を指定した場合は、どちらかに一致すれば実行
  const months = month.isWildcard ? '' : month.values.map((value) => value + '月').join('・');
  const dates = dayOfMonth.isWildcard
    ? ''
    : dayOfMonth.values
        .map((value) => {
          if (value === 'L') {
            return '月末';
          }
          if (value === 'LW') {
            return '月末の平日（土日を除く）';
          }

          return value + '日';
        })
        .join('・');

  // 日付と曜日の条件をまとめて月を付加
  const days = dayOfWeek.isWildcard ? '' : describeDays(dayOfWeek.values);
  const calendar = [dates, days].filter(Boolean).join(' または ');
  const prefix = dates && !dates.startsWith('月末') ? '毎月' : '';
  let rule = months ? months + 'の' + (calendar || '毎日') : prefix + calendar;

  // 休日条件は日付と曜日を判定した後に適用
  const filter = expression.endsWith('#') ? '平日' : expression.endsWith('$') ? '土日祝' : '';
  if (filter) {
    rule = rule ? rule + '（' + filter + 'のみ）' : filter;
  }
  if (expression.includes('@')) {
    rule = (rule || '毎日') + '（祝日を除く）';
  }

  return (rule || '毎日') + ' ' + describeTime(hour.values, minute.values);
}

/**
 * 連続した曜日を範囲で表示します。
 */
function describeDays(days: readonly (number | string)[]) {
  // 曜日範囲の末尾にある日曜は先頭にも現れる
  const values = days.includes(7) ? days.filter((day) => day !== 0) : days;
  if (values.length > 2 && consecutive(values)) {
    return WEEKDAYS[Number(values[0])] + '〜' + WEEKDAYS[Number(values.at(-1))];
  }

  return values
    .map((value) => {
      const last = String(value).endsWith('L');
      const day = Number(String(value).replace('L', ''));

      return (last ? '最終' : '') + WEEKDAYS[day] + '曜';
    })
    .join('・');
}

/**
 * 少数の時刻は列挙し、繰り返しは時間帯と分で表します。
 */
function describeTime(hours: readonly number[], minutes: readonly number[]) {
  // 日付が変わっても等間隔で繰り返す場合
  const interval = hours[1] ?? 0;
  if (
    minutes.length === 1
    && interval > 1
    && interval < 12
    && 24 % interval === 0
    && hours.length === 24 / interval
    && hours.every((hour, index) => hour === index * interval)
  ) {
    return '00:' + pad(minutes[0]!) + 'から' + interval + '時間ごと';
  }

  // 時刻が少ない場合は個別に表示
  if (hours.length * minutes.length <= 6) {
    return hours.flatMap((hour) => minutes.map((minute) => pad(hour) + ':' + pad(minute))).join('・');
  }

  // 実行する時間帯
  const band
    = hours.length === 24
      ? ''
      : (consecutive(hours) ? hours[0] + '〜' + hours.at(-1) : hours.join('・')) + '時台に';
  if (minutes.length === 60) {
    return band + '毎分';
  }

  // 毎時ゼロ分を起点とする分間隔
  const step = minutes[1] ?? 0;
  if (
    step > 0
    && minutes.length === Math.ceil(60 / step)
    && minutes.every((value, index) => value === index * step)
  ) {
    return band + (60 % step === 0 ? step + '分ごと' : '毎時0分から' + step + '分ごと');
  }

  // 連続する分は範囲で表示
  const display
    = minutes.length > 2 && consecutive(minutes) ? minutes[0] + '〜' + minutes.at(-1) : minutes.join('・');

  return (band || '毎時') + display + '分';
}

/**
 * 数値が途切れずに並ぶか判定します。
 */
function consecutive(values: readonly (number | string)[]) {
  return values.length > 1 && values.every((value, index) => value === Number(values[0]) + index);
}

/**
 * 時刻をゼロ埋めします。
 */
function pad(value: number) {
  return String(value).padStart(2, '0');
}

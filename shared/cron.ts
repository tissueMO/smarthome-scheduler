import { CronExpressionParser } from 'cron-parser';

export const ZONE = 'Asia/Tokyo';

/**
 * 設定の不備を利用者に伝えます。
 */
export class InvalidPlan extends Error {}

/**
 * 従来の月番号と曜日欄の独自記号を解釈します。
 */
export function parseCron(expression: string, currentDate = new Date()) {
  // 分から曜日までの入力形式を確認
  const fields = expression.split(/\s+/);
  if (fields.length !== 5 || !fields.every((field) => /^[\dA-Za-z*,/$#@-]+$/.test(field))) {
    throw new InvalidPlan('分、時、日、月、曜日の5項目を半角スペースで区切って入力してください。');
  }

  // 独自の休日条件を標準の曜日指定から分離
  const day = fields[4]!;
  fields[4] = ['$', '#', '@'].includes(day) ? '*' : day.replace('@', '');
  if (!fields[4] || fields.some((field) => /[$#@]/.test(field) || /H/.test(field.replace(/thu/gi, '')))) {
    throw new InvalidPlan('曜日の指定を確認してください。');
  }

  // 月の範囲と列挙だけを変換し、間隔は維持
  fields[3] = fields[3]!.replace(/(?<![\d/])\d+/g, (value) => String(Number(value) + 1));

  // 実行とプレビューに共通の日本時間で解析
  try {
    return CronExpressionParser.parse(fields.join(' '), { tz: ZONE, currentDate });
  } catch {
    throw new InvalidPlan('cron式を確認してください。月は1月を0、12月を11として指定します。');
  }
}

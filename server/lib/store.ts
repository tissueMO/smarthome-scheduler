import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { join } from 'node:path';
import { InvalidPlan, logName, minute, parsePlan, type Plan } from './scheduler.ts';

let defaultStore: ScheduleStore | undefined;

/**
 * サーバー全体で共有する設定ストアを返します。
 */
export function getStore() {
  if (!defaultStore) {
    defaultStore = new ScheduleStore(process.env.SCHEDULES_PATH || '.data');
  }

  return defaultStore;
}

/**
 * 現行形式の設定ファイルの場所を返します。
 */
export function scheduleFile(directory: string) {
  return join(directory, 'schedules.v2.json');
}

/**
 * 他の操作による変更を通知します。
 */
export class Conflict extends Error {}

/**
 * 単一プロセスで設定の検証とファイルの差し替えを直列に扱います。
 */
export class ScheduleStore {
  private file: string;
  private plan: Plan;

  /**
   * コンストラクター。
   */
  constructor(directory: string) {
    // 設定の保存先を準備
    mkdirSync(directory, { recursive: true });
    this.file = scheduleFile(directory);

    // 初回起動時のみ空の設定を使用
    const saved = existsSync(this.file);
    this.plan = saved
      ? parsePlan(JSON.parse(readFileSync(this.file, 'utf8')))
      : { targets: [], jobs: [], reservations: [] };

    this.logState(saved ? '読み込み' : '初期化');
  }

  /**
   * 期限内の設定と更新確認用の版を返します。
   */
  list() {
    // 期限を過ぎた予約を表示対象から除外
    const now = minute(new Date());
    const reservations = this.plan.reservations.filter((item) =>
      item.type === 'spot' ? item.start >= now : item.end >= now,
    );

    // 版の計算には期限切れの予約も含む保存内容を使用
    const revision = createHash('sha256').update(JSON.stringify(this.plan)).digest('hex');

    return { ...this.plan, reservations, revision };
  }

  /**
   * 一覧取得後に変更がなければ設定を置き換えます。
   */
  replace(input: unknown) {
    // 一覧の取得後に追加された予約の上書きを防止
    const { revision, ...values } = z.looseObject({ revision: z.string() }).parse(input);
    const current = this.list();
    if (revision !== current.revision) {
      throw new Conflict();
    }

    // 予約の時刻と参照先を検証
    const plan = parsePlan(values);
    const now = minute(new Date());
    for (const item of plan.reservations) {
      if (
        item.type === 'spot'
        && item.start <= now
        && !current.reservations.some(
          (old) => old.type === 'spot' && old.target === item.target && old.start === item.start,
        )
      ) {
        throw new InvalidPlan('現在より後の実行日時を指定してください。');
      }
      if (item.type === 'silent' && item.end < now) {
        throw new InvalidPlan('終了日時に過去の日時は指定できません。');
      }
    }

    return this.save(plan);
  }

  /**
   * 名前を指定して予約または抑制を追加します。
   */
  reserve(type: 'spot' | 'silent', input: unknown) {
    const item = { ...z.looseObject({}).parse(input), type };
    const current = this.list();

    return this.replace({ ...current, reservations: [...current.reservations, item] });
  }

  /**
   * 保存に成功した設定だけを実行に反映します。
   */
  private save(plan: Plan) {
    // 書き込みが完了してからファイルを差し替え
    const temp = this.file + '.tmp';
    writeFileSync(temp, JSON.stringify(plan), { mode: 0o600 });
    renameSync(temp, this.file);

    // 確定した設定を次の実行判定に反映
    this.plan = plan;

    return this.logState('更新');
  }

  /**
   * 実行判定に使う設定を記録し、同じ一覧を返します。
   */
  private logState(action: '初期化' | '読み込み' | '更新') {
    const state = this.list();
    const { targets, jobs, reservations, revision } = state;
    const spots = reservations.filter((item) => item.type === 'spot');
    const silents = reservations.filter((item) => item.type === 'silent');

    // URLを含む設定変更は版で識別し、ログには実行先名を記録
    const lines = [
      `スケジュール設定の${action}完了（JST） 版=${revision.slice(0, 12)} マスター${targets.length}件 ジョブ${jobs.length}件 スポット予約${spots.length}件 サイレント予約${silents.length}件`,
      ...targets.map(({ name }, i) => `マスター#${i + 1} [${logName(name)}]`),
      ...jobs.map(({ target, cronExpression }, i) =>
        `ジョブ#${i + 1} [${logName(target)}] ${logName(cronExpression) || '(スケジュールなし)'}`,
      ),
      ...spots.map(({ target, start }, i) => `スポット予約#${i + 1} [${logName(target)}] ${start}`),
      ...silents.map(({ target, start, end }, i) =>
        `サイレント予約#${i + 1} [${logName(target)}] ${start}...${end}`,
      ),
    ];
    console.info(lines.join('\n'));

    return state;
  }
}

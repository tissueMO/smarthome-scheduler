import { timingSafeEqual } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Conflict, type ScheduleStore } from './store.ts';
import { z } from 'zod';
import { MINUTE, NAME, InvalidPlan, minute, timeline, type Plan, type Reservation } from './scheduler.ts';

export const SPOT_INPUT = z.strictObject({ target: NAME, start: MINUTE });
export const SILENT_INPUT = z.strictObject({
  target: z.union([NAME, z.literal('*')]),
  start: MINUTE,
  end: MINUTE,
}).refine((item) => item.start < item.end);
export const TIMELINE_INPUT = z.strictObject({ start: MINUTE, end: MINUTE });

/**
 * 連携API専用トークンを検証します。
 */
export function authorized(token: string | undefined, authorization: string | undefined) {
  if (!token || !/^\S+$/.test(token)) {
    return false;
  }
  const actual = Buffer.from(/^Bearer\s+(\S+)$/i.exec((authorization ?? '').trim())?.[1] ?? '');
  const expected = Buffer.from(token);

  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * Nuxtの公開ベースパスを考慮し、外部連携APIだけを判定します。
 */
export function integrationPath(path: string, baseURL: string) {
  const pathname = path.split('?')[0] ?? '';
  const prefix = baseURL.replace(/^\/+|\/+$/g, '');
  const base = prefix ? '/' + prefix : '';
  const relative = base && pathname.startsWith(base + '/') ? pathname.slice(base.length) : pathname;
  const root = '/api/integrations/v1';

  return relative === root || relative.startsWith(root + '/');
}

/**
 * WebhookのURLを含めずに保存済み設定を返します。
 */
export function publicSchedules(plan: Plan) {
  return {
    targets: plan.targets.map(({ name }) => name),
    jobs: plan.jobs,
    reservations: plan.reservations,
  };
}

/**
 * 過去の実行記録と将来の予定を混同しないよう、現在以降を対象にします。
 */
export function upcoming(plan: Plan, input: unknown, now = new Date()) {
  const { start, end } = TIMELINE_INPUT.parse(input);
  if (start < minute(now)) {
    throw new InvalidPlan('現在以降の期間を指定してください。');
  }

  return { events: timeline(plan, start, end) };
}

/**
 * 同じ予約や抑制を再送した場合は競合として扱い、重複した実行を防ぎます。
 */
export function registerReservation(store: ScheduleStore, reservation: Reservation) {
  const { reservations } = store.list();
  if (reservations.some((item) => isDeepStrictEqual(item, reservation))) {
    throw new Conflict();
  }

  store.reserve(reservation.type, reservation);

  return { reservation };
}

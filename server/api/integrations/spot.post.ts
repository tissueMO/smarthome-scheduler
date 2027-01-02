import { isDeepStrictEqual } from 'node:util';
import { ZodError, z } from 'zod';
import { InvalidPlan, MINUTE, NAME } from '../../lib/scheduler.ts';
import { Conflict, getStore } from '../../lib/store.ts';

const SPOT_INPUT = z.strictObject({ target: NAME, start: MINUTE });

/**
 * 指定の予約を追加し、保存した内容を返します。
 */
export default defineEventHandler(async (event) => {
  if (event.context.integrationAuthorized !== true) {
    setResponseStatus(event, 401);

    return { error: { code: 'UNAUTHORIZED' } };
  }

  try {
    // リクエスト本文の読み込みと検証
    let body: unknown;
    try {
      body = await readBody(event);
    } catch {
      throw new InvalidPlan('本文の形式を確認してください。');
    }

    const reservation = { type: 'spot' as const, ...SPOT_INPUT.parse(body) };

    // 同一予約の二重登録を防止して保存
    const store = getStore();
    if (store.list().reservations.some((item) => isDeepStrictEqual(item, reservation))) {
      throw new Conflict();
    }

    store.reserve('spot', reservation);

    return { reservation };
  } catch (error) {
    if (error instanceof Conflict) {
      setResponseStatus(event, 409);

      return { error: { code: 'CONFLICT' } };
    } else if (error instanceof ZodError || error instanceof InvalidPlan) {
      setResponseStatus(event, 400);

      return { error: { code: 'INVALID_INPUT' } };
    }

    console.error('外部連携APIの処理に失敗しました。');
    setResponseStatus(event, 500);

    return { error: { code: 'UPSTREAM_ERROR' } };
  }
});

import { ZodError, z } from 'zod';
import { InvalidPlan, MINUTE, minute, timeline } from '../../lib/scheduler.ts';
import { getStore } from '../../lib/store.ts';

const TIMELINE_INPUT = z.strictObject({ start: MINUTE, end: MINUTE });

/**
 * 指定期間の実行予定だけを返します。
 */
export default defineEventHandler((event) => {
  if (event.context.integrationAuthorized !== true) {
    setResponseStatus(event, 401);

    return { error: { code: 'UNAUTHORIZED' } };
  }

  try {
    const { start, end } = TIMELINE_INPUT.parse(getQuery(event));
    if (start < minute(new Date())) {
      throw new InvalidPlan('現在以降の期間を指定してください。');
    }

    return { events: timeline(getStore().list(), start, end) };
  } catch (error) {
    if (error instanceof ZodError || error instanceof InvalidPlan) {
      setResponseStatus(event, 400);

      return { error: { code: 'INVALID_INPUT' } };
    }

    console.error('外部連携APIの処理に失敗しました。');
    setResponseStatus(event, 500);

    return { error: { code: 'UPSTREAM_ERROR' } };
  }
});

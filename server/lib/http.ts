import { ZodError } from 'zod';
import { InvalidPlan } from './scheduler';
import { Conflict, ScheduleStore } from './store';

export const store = new ScheduleStore(process.env.SCHEDULES_PATH || '.data');

/**
 * 入力の誤りと更新の競合を区別して返します。
 */
export function submit<T>(operation: () => T) {
  try {
    return operation();
  } catch (error) {
    if (error instanceof Conflict) {
      throw createError({
        statusCode: 409,
        message: '設定が変更されました。画面を再読み込みしてから、もう一度お試しください。',
      });
    }
    if (error instanceof ZodError || error instanceof InvalidPlan) {
      throw createError({
        statusCode: 400,
        message: error instanceof InvalidPlan ? error.message : '名前、URL、日時の指定を確認してください。',
      });
    }
    throw error;
  }
}

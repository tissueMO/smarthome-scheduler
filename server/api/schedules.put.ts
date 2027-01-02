import { ZodError } from 'zod';
import { InvalidPlan } from '../lib/scheduler.ts';
import { Conflict, getStore } from '../lib/store.ts';

/**
 * 一覧をまとめて更新します。
 */
export default defineEventHandler(async (event) => {
  const body = await readBody(event);

  try {
    return getStore().replace(body);
  } catch (error) {
    if (error instanceof Conflict) {
      throw createError({
        statusCode: 409,
        message: '設定が変更されました。画面を再読み込みしてから、もう一度お試しください。',
      });
    } else if (error instanceof ZodError || error instanceof InvalidPlan) {
      throw createError({
        statusCode: 400,
        message: error instanceof InvalidPlan ? error.message : '名前、URL、日時の指定を確認してください。',
      });
    }
    throw error;
  }
});

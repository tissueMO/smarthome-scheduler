import { ZodError } from 'zod';
import { InvalidPlan, PREVIEW, preview } from '../lib/scheduler.ts';

/**
 * 編集中の条件で定期実行の候補を返します。
 */
export default defineEventHandler(async (event) => {
  const body = await readBody(event);

  try {
    const { job, reservations } = PREVIEW.parse(body);

    return preview(job, reservations, new Date());
  } catch (error) {
    if (error instanceof ZodError || error instanceof InvalidPlan) {
      throw createError({
        statusCode: 400,
        message: error instanceof InvalidPlan ? error.message : '名前、URL、日時の指定を確認してください。',
      });
    }
    throw error;
  }
});

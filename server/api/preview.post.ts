import { submit } from '../lib/http';
import { PREVIEW, preview } from '../lib/scheduler';

/**
 * 編集中の条件で定期実行の候補を返します。
 */
export default defineEventHandler(async (event) => {
  const body = await readBody(event);

  return submit(() => {
    const { job, reservations } = PREVIEW.parse(body);

    return preview(job, reservations, new Date());
  });
});

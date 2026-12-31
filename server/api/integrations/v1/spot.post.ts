import { store, submit } from '../../../lib/http';
import { SPOT_INPUT } from '../../../lib/integration';
import { requireIntegration } from '../../../lib/integration-http';

/**
 * 指定の予約を追加し、保存した内容を返します。
 */
export default defineEventHandler(async (event) => {
  requireIntegration(event);
  const body = await readBody(event);

  return submit(() => {
    const reservation = SPOT_INPUT.parse(body);
    store.reserve('spot', reservation);

    return { reservation: { type: 'spot', ...reservation } };
  });
});

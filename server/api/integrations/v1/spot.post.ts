import { store } from '../../../lib/http';
import { SPOT_INPUT } from '../../../lib/integration';
import { integrationSubmit, integrationBody } from '../../../lib/integration-http';

/**
 * 指定の予約を追加し、保存した内容を返します。
 */
export default defineEventHandler((event) => {
  return integrationSubmit(event, async () => {
    const reservation = SPOT_INPUT.parse(await integrationBody(event));
    store.reserve('spot', reservation);

    return { reservation: { type: 'spot', ...reservation } };
  });
});

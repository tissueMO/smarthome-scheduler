import { store } from '../../../lib/http';
import { SILENT_INPUT, registerReservation } from '../../../lib/integration';
import { integrationSubmit, integrationBody } from '../../../lib/integration-http';

/**
 * 指定の抑制を追加し、保存した内容を返します。
 */
export default defineEventHandler((event) => {
  return integrationSubmit(event, async () => {
    const reservation = SILENT_INPUT.parse(await integrationBody(event));

    return registerReservation(store, { type: 'silent', ...reservation });
  });
});

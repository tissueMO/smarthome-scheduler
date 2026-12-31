import { store } from '../../../lib/http';
import { SILENT_INPUT } from '../../../lib/integration';
import { integrationSubmit, integrationBody } from '../../../lib/integration-http';

/**
 * 指定の抑制を追加し、保存した内容を返します。
 */
export default defineEventHandler((event) => {
  return integrationSubmit(event, async () => {
    const reservation = SILENT_INPUT.parse(await integrationBody(event));
    store.reserve('silent', reservation);

    return { reservation: { type: 'silent', ...reservation } };
  });
});

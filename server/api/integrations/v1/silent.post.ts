import { store, submit } from '../../../lib/http';
import { SILENT_INPUT } from '../../../lib/integration';
import { requireIntegration } from '../../../lib/integration-http';

/**
 * 指定の抑制を追加し、保存した内容を返します。
 */
export default defineEventHandler(async (event) => {
  requireIntegration(event);
  const body = await readBody(event);

  return submit(() => {
    const reservation = SILENT_INPUT.parse(body);
    store.reserve('silent', reservation);

    return { reservation: { type: 'silent', ...reservation } };
  });
});

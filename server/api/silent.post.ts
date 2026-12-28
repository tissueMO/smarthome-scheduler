import { store, submit } from '../lib/http';

/**
 * 指定した実行先の臨時設定を追加します。
 */
export default defineEventHandler(async (event) => {
  const body = await readBody(event);

  return submit(() => store.reserve('silent', body));
});

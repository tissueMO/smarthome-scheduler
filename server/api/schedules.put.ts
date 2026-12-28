import { store, submit } from '../lib/http';

/**
 * 一覧をまとめて更新します。
 */
export default defineEventHandler(async (event) => {
  const body = await readBody(event);

  return submit(() => store.replace(body));
});

import { store } from '../lib/http';

/**
 * 設定の一覧を返します。
 */
export default defineEventHandler((event) => {
  setResponseHeader(event, 'cache-control', 'no-store');

  return store.list();
});

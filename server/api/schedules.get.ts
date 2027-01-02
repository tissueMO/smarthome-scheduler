import { getStore } from '../lib/store.ts';

/**
 * 設定の一覧を返します。
 */
export default defineEventHandler((event) => {
  setResponseHeader(event, 'cache-control', 'no-store');

  return getStore().list();
});

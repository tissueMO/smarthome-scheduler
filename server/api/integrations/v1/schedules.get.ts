import { store } from '../../../lib/http';
import { publicSchedules } from '../../../lib/integration';
import { requireIntegration } from '../../../lib/integration-http';

/**
 * 外部連携用の設定一覧を返します。
 */
export default defineEventHandler((event) => {
  requireIntegration(event);

  return publicSchedules(store.list());
});

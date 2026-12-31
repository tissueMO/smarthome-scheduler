import { store } from '../../../lib/http';
import { publicSchedules } from '../../../lib/integration';
import { integrationSubmit } from '../../../lib/integration-http';

/**
 * 外部連携用の設定一覧を返します。
 */
export default defineEventHandler((event) => {
  return integrationSubmit(event, () => publicSchedules(store.list()));
});

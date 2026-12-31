import { store, submit } from '../../../lib/http';
import { upcoming } from '../../../lib/integration';
import { requireIntegration } from '../../../lib/integration-http';

/**
 * 指定期間の実行予定だけを返します。
 */
export default defineEventHandler((event) => {
  requireIntegration(event);

  return submit(() => upcoming(store.list(), getQuery(event)));
});

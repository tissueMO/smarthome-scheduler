import { store } from '../../../lib/http';
import { upcoming } from '../../../lib/integration';
import { integrationSubmit } from '../../../lib/integration-http';

/**
 * 指定期間の実行予定だけを返します。
 */
export default defineEventHandler((event) => {
  return integrationSubmit(event, () => upcoming(store.list(), getQuery(event)));
});

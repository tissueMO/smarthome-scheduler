import { getStore } from '../../lib/store.ts';

/**
 * 外部連携用の設定一覧を返します。
 */
export default defineEventHandler((event) => {
  if (event.context.integrationAuthorized !== true) {
    setResponseStatus(event, 401);

    return { error: { code: 'UNAUTHORIZED' } };
  }

  try {
    const plan = getStore().list();

    return {
      targets: plan.targets.map(({ name }) => name),
      jobs: plan.jobs,
      reservations: plan.reservations,
    };
  } catch {
    console.error('外部連携APIの処理に失敗しました。');
    setResponseStatus(event, 500);

    return { error: { code: 'UPSTREAM_ERROR' } };
  }
});

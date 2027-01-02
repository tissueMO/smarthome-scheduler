import { timingSafeEqual } from 'node:crypto';

const INTEGRATION_ROOT = '/api/integrations';

/**
 * 外部連携API配下を専用トークンで認証します。
 */
export default defineEventHandler((event) => {
  const config = useRuntimeConfig(event);

  // Nuxtの公開ベースパスを除いて外部連携API配下のみ判定
  const pathname = event.path.split('?')[0] ?? '';
  const prefix = config.app.baseURL.replace(/^\/+|\/+$/g, '');
  const base = prefix ? '/' + prefix : '';
  const relative = base && pathname.startsWith(base + '/') ? pathname.slice(base.length) : pathname;
  if (relative !== INTEGRATION_ROOT && !relative.startsWith(INTEGRATION_ROOT + '/')) {
    return;
  }

  // 専用トークンの設定確認と定数時間での照合
  setResponseHeader(event, 'cache-control', 'no-store');
  const token = config.integrationApiToken.trim();
  if (!token || !/^\S+$/.test(token)) {
    setResponseStatus(event, 500);

    return { error: { code: 'NOT_CONFIGURED' } };
  }

  const authorization = getHeader(event, 'authorization') ?? '';
  const provided = /^Bearer\s+(\S+)$/i.exec(authorization.trim())?.[1] ?? '';
  const actual = Buffer.from(provided);
  const expected = Buffer.from(token);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    setResponseStatus(event, 401);

    return { error: { code: 'UNAUTHORIZED' } };
  }

  event.context.integrationAuthorized = true;
});

import { authorized } from './integration';

/**
 * 連携APIへのアクセスを専用トークンに限定します。
 */
export function requireIntegration(event: Parameters<typeof getHeader>[0]) {
  const token = process.env.SCHEDULER_INTEGRATION_API_TOKEN;
  if (!token || !/^\S+$/.test(token)) {
    throw createError({ statusCode: 503, message: '連携APIが設定されていません。' });
  }
  if (!authorized(token, getHeader(event, 'authorization'))) {
    throw createError({ statusCode: 401, message: '認証できませんでした。' });
  }
  setResponseHeader(event, 'cache-control', 'no-store');
}

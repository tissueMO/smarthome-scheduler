import { authorized, integrationPath } from '../lib/integration';
import { integrationError } from '../lib/integration-http';

/**
 * 外部連携API配下を専用トークンで認証します。
 */
export default defineEventHandler((event) => {
  const config = useRuntimeConfig(event);
  if (!integrationPath(event.path, config.app.baseURL)) {
    return;
  }

  setResponseHeader(event, 'cache-control', 'no-store');
  const token = config.integrationApiToken.trim();
  if (!token || !/^\S+$/.test(token)) {
    return integrationError(event, 'NOT_CONFIGURED');
  } else if (!authorized(token, getHeader(event, 'authorization'))) {
    return integrationError(event, 'UNAUTHORIZED');
  }

  event.context.integrationAuthorized = true;
});

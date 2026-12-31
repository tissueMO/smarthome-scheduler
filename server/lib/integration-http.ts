import { ZodError } from 'zod';
import { InvalidPlan } from './scheduler.ts';
import { Conflict } from './store.ts';

const ERROR_STATUS = {
  INVALID_INPUT: 400,
  UNAUTHORIZED: 401,
  CONFLICT: 409,
  NOT_CONFIGURED: 500,
  UPSTREAM_ERROR: 500,
} as const;

type ErrorCode = keyof typeof ERROR_STATUS;
type Event = Parameters<typeof readBody>[0];

/**
 * 外部連携APIで共通のエラーを返します。
 */
export function integrationError(event: Event, code: ErrorCode) {
  setResponseStatus(event, ERROR_STATUS[code]);

  return { error: { code } };
}

/**
 * 不正な本文を入力エラーとして扱います。
 */
export async function integrationBody(event: Event) {
  try {
    return await readBody(event);
  } catch {
    throw new InvalidPlan('本文の形式を確認してください。');
  }
}

/**
 * 外部連携APIの例外を公開可能なエラーコードに変換します。
 */
export async function integrationSubmit<T>(event: Event, operation: () => T | Promise<T>) {
  // 認証ミドルウェアを通過したリクエストのみ処理
  if (event.context.integrationAuthorized !== true) {
    return integrationError(event, 'UNAUTHORIZED');
  }

  try {
    return await operation();
  } catch (error) {
    if (error instanceof Conflict) {
      return integrationError(event, 'CONFLICT');
    } else if (error instanceof ZodError || error instanceof InvalidPlan) {
      return integrationError(event, 'INVALID_INPUT');
    }

    console.error('外部連携APIの処理に失敗しました。');

    return integrationError(event, 'UPSTREAM_ERROR');
  }
}

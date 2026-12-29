import { store, submit } from '../lib/http';

/**
 * Slackのコマンドを受け取り、登録結果を直接返します。
 */
export default defineEventHandler(async (event) => {
  // 未対応の操作は画面に転送せず、アプリで拒否
  const kind = getRouterParam(event, 'kind');
  if (kind !== 'spot' && kind !== 'silent') {
    throw createError({ statusCode: 404 });
  }
  assertMethod(event, 'POST');

  // Slack コマンドの受付条件
  if (!getHeader(event, 'user-agent')?.includes('Slackbot')) {
    throw createError({ statusCode: 403 });
  }

  // 種別に応じて開始日時、終了日時、実行先を解釈
  const body = await readBody(event);
  const [start, ...parts] = String(body?.text ?? '')
    .trim()
    .split(/\s+/);
  const end = kind === 'silent' ? parts.shift() : undefined;
  const target = parts.join(' ') || '*';

  // 保存完了後に登録結果を返信
  submit(() => store.reserve(kind, kind === 'spot' ? { target, start } : { target, start, end }));

  return {
    response_type: 'in_channel',
    text:
      kind === 'spot'
        ? target + ' の臨時予約を追加しました。 ' + start
        : target + ' の定期実行を抑制します。 ' + start + ' ～ ' + end,
  };
});

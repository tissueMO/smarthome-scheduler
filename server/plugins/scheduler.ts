import { due, logName } from '../lib/scheduler.ts';
import { getStore } from '../lib/store.ts';

/**
 * 分の境界で最新の設定を参照し、終了時にタイマーを解除します。
 */
export default defineNitroPlugin((app) => {
  let timer: ReturnType<typeof setTimeout>;

  /**
   * 次の分まで待ちます。
   */
  function schedule() {
    timer = setTimeout(tick, 60000 - (Date.now() % 60000));
  }

  /**
   * 同時刻の送信先を並列に呼び出します。
   */
  async function tick() {
    // 送信の完了を待たずに次の実行を予約
    schedule();

    // 同時刻に予定された操作を並列に送信
    const targets = due(getStore().list(), new Date());
    await Promise.all(
      targets.map(async ({ name, url }) => {
        try {
          const response = await fetch(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}',
            signal: AbortSignal.timeout(30000),
          });
          await response.body?.cancel();
          if (response.ok) {
            console.info('POST', logName(name), response.status);
          } else {
            console.error(`POST失敗: [${logName(name)}] ${response.status}`);
          }
        } catch (error) {
          console.error(`POST失敗: [${logName(name)}] ${error instanceof Error ? error.name : '不明'}`);
        }
      }),
    );
  }

  // サーバーの稼働中だけタイマーを有効化
  schedule();
  app.hooks.hook('close', () => clearTimeout(timer));
});

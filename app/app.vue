<script setup lang="ts">
import {
  Clock3,
  CalendarClock,
  Link2,
  CalendarPlus,
  Plus,
  Pencil,
  Trash2,
  RefreshCw,
  X,
  Timer,
} from '@lucide/vue';
import type { Plan, Reservation } from '../server/lib/scheduler';

// 画面の区分と表示順
const TABS = [
  { key: 'jobs', label: 'スケジュール', item: 'スケジュール', icon: CalendarClock },
  { key: 'reservations', label: '予約/抑制', item: '予約', icon: CalendarPlus },
  { key: 'targets', label: 'マスター', item: 'URL', icon: Link2 },
] as const;
type Tab = (typeof TABS)[number];

// 実行予定の表示形式
const DATE_FORMAT = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  weekday: 'short',
  timeZone: 'Asia/Tokyo',
});

// 設定の取得と更新
const api = $fetch.create({ baseURL: useRuntimeConfig().app.baseURL });
const busy = ref(false);
const message = ref('');
const plan = ref<Plan & { revision: string }>();

// 一覧の表示条件
const tab = shallowRef<Tab>(TABS[0]);
const jobOrder = ref<JobOrder>('time');

// 編集中の設定
const open = ref(false);
const modal = ref<HTMLDialogElement>();
const editing = ref(-1);
const removing = ref(false);

// 実行日時のプレビュー
const times = ref<string[]>([]);
const previewError = ref('');

// 保存前の入力値
const draft = reactive({
  name: '',
  url: '',
  target: '',
  cronExpression: '',
  type: 'spot' as 'spot' | 'silent',
  start: '',
  end: '',
});

// 保存順を変えずに一覧を並べ替え
const rows = computed(() => {
  const current = plan.value;
  if (!current) {
    return [];
  }

  switch (tab.value.key) {
    case 'jobs':
      return sortedJobs(current.jobs, jobOrder.value);
    case 'reservations':
      return sortedReservations(current.reservations);
    default:
      return sortedTargets(current.targets);
  }
});

const needsTarget = computed(() => !plan.value?.targets.length && tab.value.key !== 'targets');
const title = computed(() => (removing.value ? '削除' : editing.value < 0 ? '追加' : '編集'));

// 編集内容に応じた実行日時の再計算
watch(
  () => [open.value, draft.target, draft.cronExpression],
  (_, __, cleanup) => {
    // 前の候補を破棄
    times.value = [];
    previewError.value = '';
    if (!open.value || tab.value.key !== 'jobs' || removing.value || !draft.cronExpression.trim()) {
      return;
    }

    // 入力途中の通信を抑え、古い応答は破棄
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await api<string[]>('api/preview', {
          method: 'POST',
          body: {
            job: { target: draft.target, cronExpression: draft.cronExpression },
            reservations: plan.value?.reservations,
          },
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          times.value = result;
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          previewError.value = reason(error);
        }
      }
    }, 250);

    // 再入力時に待機と通信を中止
    cleanup(() => {
      clearTimeout(timer);
      controller.abort();
    });
  },
);

/**
 * サーバーが返した入力エラーを表示します。
 */
function reason(error: unknown) {
  const response = error as { statusCode?: number; data?: { message?: string } };
  if (response.statusCode === 400 || response.statusCode === 409) {
    return response.data?.message || '入力内容を確認してください。';
  }

  return '通信に失敗しました。もう一度お試しください。';
}

/**
 * 最新の設定を読み込みます。
 */
async function reload() {
  busy.value = true;
  message.value = '';

  try {
    plan.value = await api('api/schedules');
  } catch (error) {
    message.value = reason(error);
  } finally {
    busy.value = false;
  }
}

/**
 * 新規入力または編集用の値を用意します。
 */
function edit(index = -1, remove = false) {
  message.value = '';
  editing.value = index;
  removing.value = remove;

  // 追加時の初期値に編集対象の設定を反映
  Object.assign(
    draft,
    {
      name: '',
      url: '',
      target: plan.value?.targets[0]?.name ?? '',
      cronExpression: '0 8 * * #',
      type: 'spot',
      start: '',
      end: '',
    },
    plan.value?.[tab.value.key][index],
  );

  // 入力値の準備後にダイアログを表示
  open.value = true;
  modal.value?.showModal();
}

/**
 * 編集内容を破棄します。
 */
function close() {
  modal.value?.close();
  open.value = false;
  message.value = '';
}

/**
 * 変更を保存し、確定した一覧を表示します。
 */
async function save(next: Plan) {
  busy.value = true;
  message.value = '';

  try {
    plan.value = await api('api/schedules', { method: 'PUT', body: next });
    close();
  } catch (error) {
    message.value = reason(error);
  } finally {
    busy.value = false;
  }
}

/**
 * 名前を変えた場合は参照元もまとめて更新します。
 */
function apply() {
  // 保存に失敗しても一覧を維持するための作業用コピー
  const next = structuredClone(toRaw(plan.value!));
  const { name, url, target, cronExpression, type, start, end } = draft;
  const key = tab.value.key;
  const index = editing.value < 0 ? next[key].length : editing.value;

  // 一覧の元の位置に変更を反映
  if (removing.value) {
    next[key].splice(index, 1);
  } else if (key === 'targets') {
    const old = next.targets[index]?.name;
    next.targets[index] = { name, url };

    // 名前を参照する定期実行と予約も更新
    for (const item of [...next.jobs, ...next.reservations]) {
      if (item.target === old) {
        item.target = name;
      }
    }
  } else if (key === 'jobs') {
    next.jobs[index] = { target, cronExpression };
  } else {
    const reservation: Reservation = type === 'spot' ? { type, target, start } : { type, target, start, end };
    next.reservations[index] = reservation;
  }

  return save(next);
}

onMounted(reload);
</script>

<template>
  <header>
    <div class="wrap">
      我が家のスケジューラー<span class="zone"><Clock3 :size="16" />JST</span>
    </div>
  </header>
  <main class="wrap">
    <nav aria-label="設定">
      <button
        v-for="section in TABS"
        :key="section.key"
        :aria-pressed="tab.key === section.key"
        @click="
          tab = section;
          message = '';
        "
      >
        <component
          :is="section.icon"
          :size="18"
        />{{ section.label
        }}<small>{{ plan?.[section.key].length ?? '–' }}</small>
      </button>
    </nav>
    <section>
      <div class="bar">
        <h1>{{ tab.label }}</h1>
        <select
          v-if="tab.key === 'jobs'"
          v-model="jobOrder"
          class="order"
          aria-label="スケジュールの並び順"
        >
          <option value="time">
            時間順
          </option>
          <option value="name">
            名前順
          </option>
        </select>
        <button
          aria-label="再読み込み"
          :disabled="busy"
          @click="reload"
        >
          <RefreshCw :size="17" />
        </button>
        <button
          v-if="plan && !needsTarget"
          class="primary icon-only"
          :aria-label="tab.item + 'を追加'"
          :title="tab.item + 'を追加'"
          :disabled="busy"
          @click="edit()"
        >
          <Plus :size="18" />
        </button>
      </div>
      <p
        v-if="message && !open"
        role="alert"
      >
        {{ message }}
      </p>
      <div
        v-if="!plan"
        class="empty"
      >
        {{ busy ? '読み込み中…' : '設定を読み込めませんでした。' }}
      </div>
      <div
        v-else-if="tab.key === 'targets' && !rows.length"
        class="empty"
      >
        <span class="symbol"><component
          :is="tab.icon"
          :size="32"
        /></span>
        <h2>URLがありません</h2>
        <p>名前を付けてURLを登録すると、複数のスケジュールで利用できます。</p>
      </div>
      <article
        v-for="row in rows"
        :key="row.index"
      >
        <span class="symbol"><component
          :is="tab.icon"
          :size="20"
        /></span>
        <div class="detail">
          <strong>{{ 'name' in row ? row.name : row.target === '*' ? 'すべての実行先' : row.target }}</strong>
          <span
            v-if="'url' in row"
            class="url"
          >{{ row.url }}</span>
          <div
            v-else-if="'cronExpression' in row"
            class="rule"
          >
            <code v-if="row.cronExpression">cron({{ row.cronExpression }})</code>
            <span>{{ row.description }}</span>
          </div>
          <span v-else>{{ row.type === 'spot' ? '予約' : '抑制' }} · {{ row.start.replace('T', ' ') }}
            {{ row.type === 'silent' ? '– ' + row.end.replace('T', ' ') : '' }}</span>
        </div>
        <div class="actions">
          <button
            :disabled="busy"
            aria-label="編集"
            @click="edit(row.index)"
          >
            <Pencil />
          </button>
          <button
            :disabled="busy"
            aria-label="削除"
            @click="edit(row.index, true)"
          >
            <Trash2 />
          </button>
        </div>
      </article>
    </section>
  </main>
  <dialog
    ref="modal"
    aria-labelledby="title"
    @cancel.prevent="!busy && close()"
  >
    <form @submit.prevent="apply">
      <div class="bar">
        <h2 id="title">
          {{ tab.item }}の{{ title }}
        </h2>
        <button
          type="button"
          aria-label="閉じる"
          :disabled="busy"
          @click="close"
        >
          <X :size="20" />
        </button>
      </div>
      <div
        v-if="open"
        class="dialog-body"
      >
        <p v-if="removing">
          <strong>{{ draft.name || (draft.target === '*' ? 'すべての実行先' : draft.target) }}</strong>の{{
            tab.item
          }}を削除しますか？
        </p>
        <template v-else-if="tab.key === 'targets'">
          <label>名前<input
            v-model.trim="draft.name"
            placeholder="リビングの照明"
            required
            maxlength="120"
          ></label>
          <label>実行先URL<input
            v-model.trim="draft.url"
            type="url"
            placeholder="https://"
            required
          ></label>
          <p>実行時に、このURLへ空のJSONオブジェクト（{}）をPOSTします。</p>
        </template>
        <template v-else>
          <label v-if="tab.key === 'reservations'">種別<select
            v-model="draft.type"
            @change="draft.target = plan?.targets[0]?.name ?? ''"
          >
            <option value="spot">予約</option>
            <option value="silent">抑制</option>
          </select></label>
          <label>実行先<select
            v-model="draft.target"
            required
          >
            <option
              v-if="draft.type === 'silent'"
              value="*"
            >すべての実行先</option>
            <option
              v-for="item in plan?.targets"
              :key="item.name"
              :value="item.name"
            >{{ item.name }}</option>
          </select></label>
          <template v-if="tab.key === 'jobs'">
            <label>cron式<input
              v-model="draft.cronExpression"
              class="cron"
              placeholder="空欄で定期実行を停止"
              maxlength="200"
            ></label>
            <p>分・時・日・月（0〜11）・曜日（0〜6）<br>曜日欄の指定 # 平日 / $ 土日祝 / @ 祝日を除く</p>
            <div
              class="preview"
              aria-live="polite"
            >
              <strong><Timer :size="17" />次回以降の実行日時（JST）</strong>
              <p
                v-if="previewError"
                role="alert"
              >
                {{ previewError }}
              </p>
              <p v-else-if="!draft.cronExpression.trim()">
                定期実行は停止中です。
              </p>
              <p v-else-if="!times.length">
                実行日時を確認中…
              </p>
              <div
                v-for="time in times"
                :key="time"
                class="time"
              >
                {{ DATE_FORMAT.format(new Date(time + '+09:00')) }}<b>{{ time.slice(11) }}</b>
              </div>
            </div>
          </template>
          <template v-else>
            <label>{{ draft.type === 'spot' ? '実行日時' : '開始日時' }}（JST）<input
              v-model="draft.start"
              type="datetime-local"
              required
            ></label>
            <label v-if="draft.type === 'silent'">終了日時（指定した分まで抑制）<input
              v-model="draft.end"
              type="datetime-local"
              required
            ></label>
          </template>
        </template>
      </div>
      <p
        v-if="message"
        role="alert"
      >
        {{ message }}
      </p>
      <footer>
        <button
          type="button"
          :disabled="busy"
          @click="close"
        >
          キャンセル
        </button>
        <button
          class="primary"
          :class="{ danger: removing }"
          :disabled="busy || !!previewError"
        >
          {{ removing ? '削除' : '保存' }}
        </button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
:global(body),
dialog {
  touch-action: manipulation;
}
:global(body) {
  margin: 0;
  background: #f6f6f6;
  color: #222;
  font-family: sans-serif;
  overflow-wrap: anywhere;
  font-size: 15px;
  line-height: 1.5;
}
* {
  box-sizing: border-box;
}
.wrap {
  width: min(960px, 92%);
  margin: auto;
}
header {
  background: #161616;
  color: white;
}
header .wrap,
.bar,
button,
nav,
article,
.symbol,
.zone,
.actions,
footer,
.preview strong,
.time {
  display: flex;
  align-items: center;
  gap: 10px;
}
header .wrap {
  height: 76px;
  font-weight: 650;
  font-size: 19px;
  letter-spacing: -0.5px;
}
.zone {
  margin-left: auto;
  font-size: 13px;
  color: #ddd;
  font-weight: 500;
  letter-spacing: 0;
}
.symbol {
  justify-content: center;
  border-radius: 12px;
  flex: none;
  width: 40px;
  height: 40px;
  background: #f2f2f2;
  color: #333;
}
nav {
  margin: 34px 0 20px;
  gap: 6px;
}
button {
  border: none;
  background: transparent;
  color: #555;
  padding: 10px 13px;
  border-radius: 9px;
  font-family: inherit;
  font-weight: 600;
  font-size: 14px;
  cursor: pointer;
  justify-content: center;
}
button:hover,
nav button[aria-pressed='true'] {
  background: #e6e6e6;
  color: #111;
}
button:disabled {
  opacity: 0.42;
  cursor: default;
}
small {
  background: #ffffffbf;
  border-radius: 6px;
  padding: 2px 7px;
}
section,
dialog {
  background: white;
  border: 1px solid #dedede;
  border-radius: 18px;
  box-shadow: 0 5px 20px #00000006;
}
.bar,
article {
  padding: 22px 26px;
}
h1,
h2 {
  margin: 0 auto 0 0;
  letter-spacing: -0.6px;
  font-size: 23px;
}
h2 {
  font-size: 20px;
}
.primary {
  background: #191919;
  color: white;
  padding: 12px 18px;
}
.primary.icon-only {
  padding: 0;
  width: 40px;
  height: 40px;
}
select.order {
  width: auto;
  margin: 0;
  padding: 8px;
}
.primary:hover {
  background: #383838;
  color: white;
}
.empty,
article {
  border-top: 1px solid #e9e9e9;
}
.empty {
  padding: 68px 24px;
  text-align: center;
}
.empty .symbol {
  margin: 0 auto 16px;
  width: 64px;
  height: 64px;
  border-radius: 21px;
}
p,
.detail span {
  color: #555;
  font-size: 14px;
  margin: 6px 0;
}
article {
  gap: 16px;
  padding-block: 18px;
}
.detail {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 4px;
  min-width: 0;
}
.detail span {
  margin: 0;
}
.rule {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
}
code,
.url,
input[type="url"],
input.cron {
  font-family: monospace;
  font-variant-ligatures: none;
}
code {
  color: #333;
  font-size: 13px;
  padding: 3px 7px;
  border-radius: 5px;
  background: #f3f3f3;
}
.actions {
  margin-left: auto;
  gap: 0;
}
.actions button {
  padding: 10px;
}
.actions svg {
  width: 17px;
  height: 17px;
}
dialog {
  --dialog-padding: 24px;
  width: min(92%, 470px);
  max-height: 92dvh;
  overflow: hidden;
  color: inherit;
  padding: 0;
  overflow-wrap: anywhere;
}
dialog::backdrop {
  background: #00000070;
}
form {
  display: flex;
  flex-direction: column;
  max-height: calc(92dvh - 2px);
}
dialog .bar {
  flex: none;
  padding: 14px var(--dialog-padding) 0;
}
.dialog-body {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 0 var(--dialog-padding) 20px;
}
form > [role='alert'] {
  margin: 0 var(--dialog-padding) 10px;
  overflow-y: auto;
}
label {
  display: block;
  font-size: 14px;
  font-weight: 600;
  margin-top: 18px;
}
input,
select {
  display: block;
  width: 100%;
  min-width: 0;
  border: 1px solid #bcbcbc;
  border-radius: 8px;
  background: white;
  padding: 10px;
  color: inherit;
  font-family: inherit;
  font-weight: 400;
  font-size: 16px;
  margin-top: 6px;
}
input[type="datetime-local"] {
  appearance: none;
  max-width: 100%;
  min-height: 46px;
}
input::-webkit-date-and-time-value {
  min-width: 0;
  text-align: left;
}
input:focus,
select:focus {
  outline: 2px solid #333;
}
form p {
  font-size: 13px;
  line-height: 1.7;
}
.preview {
  padding: 16px 20px;
  margin-top: 20px;
  background: #f5f5f5;
  border-radius: 12px;
  font-size: 14px;
  color: #222;
}
.time {
  justify-content: space-between;
  margin-top: 9px;
  font-variant-numeric: tabular-nums;
}
footer {
  flex: none;
  justify-content: flex-end;
  border-top: 1px solid #e9e9e9;
  padding: 14px var(--dialog-padding);
}
[role='alert'] {
  padding: 12px;
  border-left: 3px solid #222;
  color: #222;
  background: #eee;
}
.danger {
  background: #111;
  font-weight: 700;
}
@media (max-width: 640px) {
  header .wrap {
    font-size: 16px;
    height: 64px;
  }
  .zone {
    font-size: 12px;
    gap: 4px;
  }
  nav {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    margin: 20px 0 14px;
    gap: 0;
  }
  nav button {
    font-size: 13px;
    padding: 10px 6px;
    gap: 4px;
    flex-direction: column;
    min-width: 0;
  }
  nav svg {
    display: none;
  }
  .bar,
  article {
    padding: 15px;
    gap: 5px;
  }
  h1 {
    font-size: clamp(14px, 4vw, 18px);
  }
  .bar {
    flex-wrap: wrap;
  }
  select.order {
    padding: 8px 4px;
  }
  .bar button:not(.primary) {
    padding: 8px;
  }
  button,
  .primary {
    padding: 10px;
    font-size: 13px;
    gap: 4px;
  }
  article .symbol {
    display: none;
  }
  .actions button {
    padding: 8px;
  }
  dialog {
    --dialog-padding: 18px;
  }
}
</style>

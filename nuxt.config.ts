export default defineNuxtConfig({
  modules: ['@nuxt/eslint'],
  ssr: false,
  devtools: { enabled: false },
  app: { head: { title: '我が家のスケジューラー', htmlAttrs: { lang: 'ja' } } },
  runtimeConfig: { integrationApiToken: '' },
  compatibilityDate: '2026-01-01',

  // 操作名のないリクエストも含めて同じハンドラーで判定
  serverHandlers: [
    '/api/actions',
    '/api/actions/**:kind',
    '/actions',
    '/actions/**:kind',
  ].map((route) => ({ route, handler: '~~/server/handlers/actions.ts' })),

  eslint: {
    config: {
      tooling: { jsdoc: true, regexp: false, unicorn: false },
      stylistic: {
        semi: true,
        commaDangle: 'always-multiline',
        quotes: 'single',
        arrowParens: true,
      },
    },
  },
});

export default defineNuxtConfig({
  modules: ['@nuxt/eslint'],
  ssr: false,
  devtools: { enabled: false },
  app: { head: { title: '我が家のスケジューラー', htmlAttrs: { lang: 'ja' } } },
  compatibilityDate: '2026-01-01',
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

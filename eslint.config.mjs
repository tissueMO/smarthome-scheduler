import withNuxt from './.nuxt/eslint.config.mjs';

export default withNuxt({
  files: ['**/*.{ts,mjs,vue}'],
  rules: {
    'jsdoc/multiline-blocks': ['error', { noSingleLineBlocks: true }],
    'jsdoc/require-jsdoc': ['error', {
      require: {
        ClassDeclaration: true,
        FunctionDeclaration: true,
        MethodDefinition: true,
      },
    }],
    '@stylistic/brace-style': ['error', '1tbs'],
    '@stylistic/lines-around-comment': ['error', { beforeLineComment: true, allowBlockStart: true, allowClassStart: true }],
    '@stylistic/padding-line-between-statements': [
      'error',
      { blankLine: 'always', prev: '*', next: 'return' },
      { blankLine: 'always', prev: 'import', next: '*' },
      { blankLine: 'any', prev: 'import', next: 'import' },
    ],
    'curly': ['error', 'all'],
  },
});

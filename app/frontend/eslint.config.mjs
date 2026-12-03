// S6.7（FIX-Q2）：ESLint flat config（TypeScript + React Hooks 基础规则）。
//
// 目标：让 `npm run lint` 可运行并拦住新引入的明显问题；历史遗留以 warn 呈现，不强制一次清零。
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default tseslint.config(
  {
    ignores: ["dist/**", "node_modules/**", "android/**", ".vite/**", "public/**", "*.config.js"],
  },
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: { ...globals.browser, ...globals.es2021 },
    },
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // 既有代码风格：允许 _ 前缀未使用参数；避免把历史告警全部升级为 error
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-empty-object-type": "warn",
      "@typescript-eslint/ban-ts-comment": "warn",
      "no-empty": ["error", { allowEmptyCatch: true }],
      "react-hooks/exhaustive-deps": "warn",
      "@typescript-eslint/no-non-null-assertion": "off",
    },
  },
  {
    // 测试与配置文件：Node 全局
    files: ["**/*.test.{ts,tsx}", "src/test/**", "vite.config.ts", "scripts/**"],
    languageOptions: { globals: { ...globals.node } },
  }
);

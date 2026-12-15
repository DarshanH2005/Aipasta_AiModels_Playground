import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const nextConfigs = compat.extends("next/core-web-vitals").map((config) => {
  if (config.files || config.ignores) {
    return config;
  }
  return {
    ...config,
    files: ["**/*.{js,jsx,mjs,cjs}"],
  };
});

const eslintConfig = [
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      "unused/**",
      "next-env.d.ts",
    ],
  },
  ...nextConfigs,
];

export default eslintConfig;

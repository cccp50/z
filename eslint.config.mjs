import next from "eslint-config-next";
import nextTs from "eslint-config-next/typescript";

const configs = [
  {
    // 4windows/app — готовая сборка приложения (минифицированные бандлы),
    // её линтить нельзя: исходники в src/.
    ignores: ["out/**", "node_modules/**", ".next/**", "scripts/**", "4windows/**"],
  },
  ...next,
  ...nextTs,
  {
    rules: {
      // В проекте осознанно используются _-префиксы для неиспользуемых параметров.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    // Картинки в этом приложении — data-URL/blob из зашифрованного vault
    // (IndexedDB/обёртка), а сборка — статический экспорт без сервера.
    // next/image здесь не применим: он требует загрузчика и не работает с data:.
    files: [
      "src/components/klaster/CardView.tsx",
      "src/components/klaster/BoardThumb.tsx",
      "src/components/klaster/Dialogs.tsx",
    ],
    rules: {
      "@next/next/no-img-element": "off",
    },
  },
];

export default configs;

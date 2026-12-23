import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import base from "./base.js";

/** Lint rules for React (browser) workspaces. */
export default tseslint.config(...base, reactHooks.configs.flat["recommended-latest"] ?? reactHooks.configs.flat.recommended, {
  files: ["src/**/*.{ts,tsx}"],
  languageOptions: {
    globals: { ...globals.browser },
  },
});

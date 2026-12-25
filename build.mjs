// Build the TUI entry point into plain JS with Solid's Babel transform.
// OpenCode's runtime rewrites bare imports such as `solid-js` and
// `@opentui/solid` to its own bundled copies, so they stay external here.

import { transformFileAsync } from "@babel/core";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(root, "src");
const distDir = path.join(root, "dist");

fs.mkdirSync(distDir, { recursive: true });

const result = await transformFileAsync(path.join(srcDir, "tui.tsx"), {
  babelrc: false,
  configFile: false,
  presets: [
    ["@babel/preset-typescript", { isTSX: true, allExtensions: true }],
    ["babel-preset-solid", { moduleName: "@opentui/solid", generate: "universal" }],
  ],
});

if (!result?.code) throw new Error("Babel produced no output for src/tui.tsx");
fs.writeFileSync(path.join(distDir, "tui.js"), result.code);

// Pure core is already plain ESM; ship it alongside the compiled TUI.
fs.copyFileSync(path.join(srcDir, "core.js"), path.join(distDir, "core.js"));

console.log(`Built dist/tui.js (${Buffer.byteLength(result.code)} bytes) and dist/core.js`);

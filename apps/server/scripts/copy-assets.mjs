// tsc only emits .ts -> .js; it does not copy non-TS files (fonts, images)
// into dist/. This script runs after `tsc` to mirror src/assets into
// dist/assets so runtime code (e.g. the invoice PDF renderer) can find
// them at the same relative path in both dev (tsx, reading from src/) and
// production (node, reading from dist/).
import { cpSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const srcAssets = join(__dirname, "../src/assets");
const distAssets = join(__dirname, "../dist/assets");

if (existsSync(srcAssets)) {
  cpSync(srcAssets, distAssets, { recursive: true });
  console.log(`Copied ${srcAssets} -> ${distAssets}`);
}

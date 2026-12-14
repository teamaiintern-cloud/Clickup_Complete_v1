#!/usr/bin/env node
/**
 * Production-only node_modules trimmer for low-disk local runtime (`npm run start`).
 *
 * Safe & 100% reversible: running `npm install` restores all dev/build packages
 * and the `@next/swc-*` compiler binary immediately.
 *
 * Removes:
 *   1. Build/dev-only `@next/swc-*` compiler binaries (~141 MiB on Windows; not
 *      used by `next start` when `next.config.mjs` is plain JS).
 *   2. Non-runtime TypeScript declaration files (`*.d.ts`, `*.d.mts`, `*.d.cts`),
 *      source maps (`*.map`), and markdown docs (`README.md`, `CHANGELOG.md`,
 *      `HISTORY.md`) inside `node_modules/`.
 *   3. Unused `@img/sharp-wasm32` and non-current-platform `@img/sharp-*` binaries
 *      when the current platform's native sharp binary is present (~8.4 MiB).
 *   4. Unused `date-fns/locale` directory (~6.3 MiB; app uses default English locale).
 */

const fs = require("node:fs");
const path = require("node:path");

const NM_DIR = path.resolve(process.cwd(), "node_modules");

function measureDir(dir) {
  let total = 0;
  if (!fs.existsSync(dir)) return 0;
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const fp = path.join(cur, e.name);
      if (e.isDirectory()) stack.push(fp);
      else {
        try {
          total += fs.statSync(fp).size;
        } catch {}
      }
    }
  }
  return total;
}

function removeDirSafe(target) {
  if (!fs.existsSync(target)) return 0;
  const sz = measureDir(target);
  fs.rmSync(target, { recursive: true, force: true });
  return sz;
}

function removeBuildOnlySwc() {
  const nextScope = path.join(NM_DIR, "@next");
  if (!fs.existsSync(nextScope)) return 0;
  let removed = 0;
  for (const e of fs.readdirSync(nextScope, { withFileTypes: true })) {
    if (e.isDirectory() && e.name.startsWith("swc-")) {
      removed += removeDirSafe(path.join(nextScope, e.name));
    }
  }
  return removed;
}

function removeUnusedSharpBinaries() {
  const imgScope = path.join(NM_DIR, "@img");
  if (!fs.existsSync(imgScope)) return 0;
  const nativeTag = `${process.platform}-${process.arch}`;
  const entries = fs.readdirSync(imgScope, { withFileTypes: true });
  const hasNative = entries.some(
    (e) => e.isDirectory() && e.name.startsWith(`sharp-${nativeTag}`)
  );
  if (!hasNative) return 0;

  let removed = 0;
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    if (
      e.name === "sharp-wasm32" ||
      (e.name.startsWith("sharp-") &&
        !e.name.includes(nativeTag) &&
        !e.name.startsWith("sharp-libvips-dev"))
    ) {
      removed += removeDirSafe(path.join(imgScope, e.name));
    }
  }
  return removed;
}

function removeUnusedDateFnsLocales() {
  const localeDir = path.join(NM_DIR, "date-fns", "locale");
  if (!fs.existsSync(localeDir)) return 0;
  let removed = 0;
  for (const e of fs.readdirSync(localeDir, { withFileTypes: true })) {
    // Keep default en-US locale used by date-fns/_lib/defaultLocale.js
    if (e.name === "en-US" || e.name.startsWith("en-US.") || e.name === "_lib") {
      continue;
    }
    const target = path.join(localeDir, e.name);
    if (e.isDirectory()) {
      removed += removeDirSafe(target);
    } else {
      try {
        removed += fs.statSync(target).size;
        fs.unlinkSync(target);
      } catch {}
    }
  }
  return removed;
}

function removeNonRuntimeFiles(dir) {
  let removed = 0;
  const stack = [dir];
  const removableNames = new Set([
    "readme.md",
    "changelog.md",
    "history.md",
    "contributing.md",
    "security.md",
  ]);

  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const fp = path.join(cur, e.name);
      if (e.isDirectory()) {
        stack.push(fp);
        continue;
      }
      const lower = e.name.toLowerCase();
      const shouldDrop =
        lower.endsWith(".map") ||
        lower.endsWith(".d.ts") ||
        lower.endsWith(".d.mts") ||
        lower.endsWith(".d.cts") ||
        removableNames.has(lower);
      if (shouldDrop) {
        try {
          const sz = fs.statSync(fp).size;
          fs.unlinkSync(fp);
          removed += sz;
        } catch {}
      }
    }
  }
  return removed;
}

if (!fs.existsSync(NM_DIR)) {
  console.log("node_modules not found; nothing to prune.");
  process.exit(0);
}

const before = measureDir(NM_DIR);
const swcSaved = removeBuildOnlySwc();
const sharpSaved = removeUnusedSharpBinaries();
const localeSaved = removeUnusedDateFnsLocales();
const metaSaved = removeNonRuntimeFiles(NM_DIR);
const after = measureDir(NM_DIR);

console.log(
  `[prune-prod-nm] Before: ${(before / 1048576).toFixed(2)} MiB (${(before / 1e6).toFixed(2)} MB)`
);
console.log(
  `[prune-prod-nm] Removed @next/swc-*: ${(swcSaved / 1048576).toFixed(2)} MiB | sharp-wasm/other: ${(sharpSaved / 1048576).toFixed(2)} MiB | date-fns/locale: ${(localeSaved / 1048576).toFixed(2)} MiB | maps/types/docs: ${(metaSaved / 1048576).toFixed(2)} MiB`
);
console.log(
  `[prune-prod-nm] After:  ${(after / 1048576).toFixed(2)} MiB (${(after / 1e6).toFixed(2)} MB)`
);

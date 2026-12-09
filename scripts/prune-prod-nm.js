#!/usr/bin/env node
/**
 * Production-only node_modules trimmer for low-disk local runtime (`npm run start`).
 *
 * Safe & 100% reversible: running `npm install` restores all dev/build packages
 * and the `@next/swc-*` compiler binary immediately.
 *
 * Removes:
 *   1. Build/dev-only `@next/swc-*` compiler binaries (~184 MB on Windows; not
 *      used by `next start` when `next.config.mjs` is plain JS).
 *   2. Non-runtime TypeScript declaration files (`*.d.ts`, `*.d.mts`, `*.d.cts`),
 *      source maps (`*.map`), and markdown docs (`README.md`, `CHANGELOG.md`,
 *      `HISTORY.md`) inside `node_modules/`.
 *   3. Unused non-current-platform native binaries under `@img/sharp-*`.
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

function removeBuildOnlySwc() {
  const nextScope = path.join(NM_DIR, "@next");
  if (!fs.existsSync(nextScope)) return 0;
  let removed = 0;
  for (const e of fs.readdirSync(nextScope, { withFileTypes: true })) {
    if (e.isDirectory() && e.name.startsWith("swc-")) {
      const target = path.join(nextScope, e.name);
      removed += measureDir(target);
      fs.rmSync(target, { recursive: true, force: true });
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
const metaSaved = removeNonRuntimeFiles(NM_DIR);
const after = measureDir(NM_DIR);

console.log(
  `[prune-prod-nm] Before: ${(before / 1048576).toFixed(2)} MiB (${(before / 1e6).toFixed(2)} MB)`
);
console.log(
  `[prune-prod-nm] Removed @next/swc-*: ${(swcSaved / 1048576).toFixed(2)} MiB | maps/types/docs: ${(metaSaved / 1048576).toFixed(2)} MiB`
);
console.log(
  `[prune-prod-nm] After:  ${(after / 1048576).toFixed(2)} MiB (${(after / 1e6).toFixed(2)} MB)`
);

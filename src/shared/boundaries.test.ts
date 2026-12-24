import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

// Machine check of the product/demo zone boundaries described in
// docs/web-demo-plan.md §4. Production files only; test files and the test
// helper desk-contract.ts may use node:test etc.

const repoRoot = path.resolve(__dirname, "..", "..");
const srcRoot = path.join(repoRoot, "src");
const ZONES = ["shared", "desktop", "webdemo"] as const;
type Zone = typeof ZONES[number];

const NODE_BUILTIN = /^(node:|fs$|path$|os$|crypto$|url$|events$|stream$|util$|buffer$|child_process$|module$|sqlite$|fs\/|path\/)/;

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else if (entry.endsWith(".ts") && !entry.endsWith(".test.ts") && entry !== "desk-contract.ts") files.push(full);
  }
  return files;
}

function importsOf(file: string): string[] {
  const text = readFileSync(file, "utf8");
  const found: string[] = [];
  const patterns = [
    /(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?[^"'\n]*?\sfrom\s+["']([^"']+)["']/g,
    /(?:^|\n)\s*import\s+["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g
  ];
  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text))) found.push(match[1]!);
  }
  return found;
}

function zoneOfFile(file: string): Zone | null {
  const relative = path.relative(srcRoot, file).split(path.sep)[0];
  return (ZONES as readonly string[]).includes(relative ?? "") ? relative as Zone : null;
}

function targetZone(file: string, specifier: string): Zone | null {
  if (!specifier.startsWith(".")) return null;
  const resolved = path.resolve(path.dirname(file), specifier);
  return zoneOfFile(resolved.endsWith(".ts") ? resolved : `${resolved}.ts`);
}

test("zone import boundaries: shared is platform-neutral; demo and desktop never import each other", () => {
  const violations: string[] = [];
  for (const zone of ZONES) {
    for (const file of walk(path.join(srcRoot, zone))) {
      const where = path.relative(repoRoot, file);
      for (const specifier of importsOf(file)) {
        if (specifier.startsWith(".")) {
          const target = targetZone(file, specifier);
          if (target === null) violations.push(`${where} imports outside a zone: ${specifier}`);
          else if (zone === "shared" && target !== "shared") violations.push(`${where} (shared) must not import zone ${target}: ${specifier}`);
          else if (zone === "webdemo" && target !== "webdemo" && target !== "shared") violations.push(`${where} (webdemo) must not import zone ${target}: ${specifier}`);
          else if (zone === "desktop" && target === "webdemo") violations.push(`${where} (desktop) must not import webdemo: ${specifier}`);
        } else if (specifier === "electron") {
          if (zone !== "desktop") violations.push(`${where} (${zone}) must not import electron`);
        } else if (NODE_BUILTIN.test(specifier)) {
          if (zone !== "desktop") violations.push(`${where} (${zone}) must not import Node builtin ${specifier}`);
        }
      }
    }
  }
  assert.deepEqual(violations, [], `Zone boundary violations:\n${violations.join("\n")}`);
});

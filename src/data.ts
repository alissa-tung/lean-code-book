import fs from "node:fs";
import path from "node:path";
import type { Highlighted, LeanModule } from "./highlighted";
import type {} from "./nodeTypes";

const cache = new Map<string, LeanModule>();
const useCache = process.env["NODE_ENV"] === "production";

export function loadLeanModule(
  name: string,
  dataDir = path.join(process.cwd(), "data"),
): LeanModule {
  const file = path.join(dataDir, `${name}.json`);
  const cached = useCache ? cache.get(file) : undefined;
  if (cached !== undefined) return cached;
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    throw new Error(
      `No extraction data for Lean module '${name}' (expected ${file}). ` +
        `Build your Lean project and run lake exe lean-code-extract ${name} "${file}".`,
    );
  }
  const mod = JSON.parse(raw) as LeanModule;
  cache.set(file, mod);
  return mod;
}

export function leanAnchor(moduleName: string, anchor: string, dataDir?: string): Highlighted {
  const mod = loadLeanModule(moduleName, dataDir);
  const hl = mod.anchors[anchor];
  if (hl === undefined) {
    throw new Error(
      `Lean module '${moduleName}' has no anchor '${anchor}'. ` +
        `Available anchors: ${Object.keys(mod.anchors).sort().join(", ")}`,
    );
  }
  return hl;
}

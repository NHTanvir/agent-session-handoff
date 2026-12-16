import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { slug } from "./git.ts";
import { type Handoff, parse, render } from "./handoff.ts";

export const DIR = ".handoffs";

function atomic(file: string, content: string): void {
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  writeFileSync(temp, content);
  renameSync(temp, file);
}

export const branchDir = (root: string, branch: string): string => join(root, DIR, slug(branch));

export function fileName(h: Handoff): string {
  return `${h.meta.date.replace(/[:.]/g, "-")}-${h.meta.agent}-${h.meta.session.replace(/[^a-z0-9]/gi, "").slice(0, 8) || "manual"}.md`;
}

export function save(root: string, h: Handoff): string {
  const dir = branchDir(root, h.meta.branch);
  mkdirSync(dir, { recursive: true });
  const name = fileName(h);
  atomic(join(dir, name), render(h));
  atomic(join(dir, "latest.md"), `${name}\n`);
  return join(dir, name);
}

export function list(root: string, branch?: string): { file: string; handoff: Handoff }[] {
  const base = join(root, DIR);
  if (!existsSync(base)) return [];
  const dirs = branch !== undefined ? [slug(branch)] : readdirSync(base);
  const out: { file: string; handoff: Handoff }[] = [];
  for (const d of dirs) {
    const dir = join(base, d);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      if (!name.endsWith(".md") || name === "latest.md") continue;
      try {
        out.push({ file: join(dir, name), handoff: parse(readFileSync(join(dir, name), "utf8")) });
      } catch {
        // skip files that are not handoffs
      }
    }
  }
  return out.sort((a, b) => a.handoff.meta.date.localeCompare(b.handoff.meta.date));
}

export function latest(root: string, branch: string): { file: string; handoff: Handoff } | null {
  return list(root, branch).at(-1) ?? null;
}

export function prune(root: string, keep: number, branch?: string): string[] {
  const removed: string[] = [];
  const groups = new Map<string, { file: string; handoff: Handoff }[]>();
  for (const e of list(root, branch))
    groups.set(e.handoff.meta.branch, [...(groups.get(e.handoff.meta.branch) ?? []), e]);
  for (const items of groups.values()) {
    for (const old of items.slice(0, Math.max(0, items.length - keep))) {
      rmSync(old.file);
      removed.push(old.file);
    }
  }
  return removed;
}

export { atomic };

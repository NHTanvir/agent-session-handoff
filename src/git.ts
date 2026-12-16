import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string | null> {
  try {
    return (await run("git", args, { cwd, maxBuffer: 16 << 20 })).stdout;
  } catch {
    return null;
  }
}

export interface GitFacts {
  branch: string;
  head: string;
  status: string[];
  diffStat: string;
  inRepo: boolean;
}

export const slug = (branch: string): string =>
  branch
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "_no-branch";

export async function gitFacts(cwd: string): Promise<GitFacts> {
  const branch = (await git(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]))?.trim();
  if (!branch) return { branch: "", head: "", status: [], diffStat: "", inRepo: false };
  const head = ((await git(cwd, ["rev-parse", "--short", "HEAD"])) ?? "").trim();
  const status = ((await git(cwd, ["status", "--porcelain"])) ?? "").split("\n").filter(Boolean);
  const diffStat = ((await git(cwd, ["diff", "--stat", "HEAD"])) ?? "").trim().split("\n").slice(-1)[0] ?? "";
  return { branch, head, status, diffStat, inRepo: true };
}

export async function toplevel(cwd: string): Promise<string> {
  return ((await git(cwd, ["rev-parse", "--show-toplevel"])) ?? cwd).trim() || cwd;
}

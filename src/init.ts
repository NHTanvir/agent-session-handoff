import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Agent } from "./types.ts";

type Json = Record<string, unknown>;
type Group = { hooks?: { command?: string }[] };

const EVENTS: Record<Agent, { pre: string; end: string; start: string }> = {
  claude: { pre: "PreCompact", end: "SessionEnd", start: "SessionStart" },
  codex: { pre: "PreCompact", end: "SessionEnd", start: "SessionStart" },
  gemini: { pre: "PreCompress", end: "SessionEnd", start: "SessionStart" },
};

export const settingsFile = (agent: Agent): string =>
  agent === "claude"
    ? ".claude/settings.json"
    : agent === "gemini"
      ? ".gemini/settings.json"
      : ".codex/hooks.json";

export function merge(existing: string | null, agent: Agent, prefix: string): string {
  let data: Json = {};
  if (existing?.trim()) {
    try {
      data = JSON.parse(existing) as Json;
    } catch (error) {
      throw new Error(`settings file is not plain JSON (${(error as Error).message}); add the hooks by hand`);
    }
  }
  const hooks = (
    typeof data.hooks === "object" && data.hooks !== null && !Array.isArray(data.hooks) ? data.hooks : {}
  ) as Record<string, Group[]>;
  const ev = EVENTS[agent];
  const entry = (event: string, matcher?: string) => ({
    ...(matcher ? { matcher } : {}),
    hooks: [
      {
        type: "command",
        command: `${prefix} hook --agent ${agent} --event ${event}`,
        ...(agent === "gemini" ? { name: `handoff-${event}`, timeout: 10000 } : { timeout: 15 }),
      },
    ],
  });
  const add: [string, ReturnType<typeof entry>][] = [
    [ev.pre, entry("precompact")],
    [ev.end, entry("session-end")],
    [
      ev.start,
      entry(
        "session-start",
        agent === "gemini"
          ? "startup|resume|clear"
          : agent === "claude"
            ? "startup|resume|compact"
            : "startup|resume|compact",
      ),
    ],
  ];
  for (const [event, e] of add)
    hooks[event] = [
      ...(hooks[event] ?? []).filter(
        (g) =>
          !(g.hooks ?? []).some((h) =>
            /\bhook --agent (?:claude|codex|gemini) --event (?:precompact|session-end|session-start)\b/.test(
              h.command ?? "",
            ),
          ),
      ),
      e,
    ];
  data.hooks = hooks;
  return `${JSON.stringify(data, null, 2)}\n`;
}

export const COMMAND = `---
description: Write the narrative part of the session handoff
allowed-tools: Bash(handoff write:*)
---

Write what the next session needs. For each of these, run \`handoff write --section "<name>" --text "<one short paragraph or bullet list>"\`:

- Decisions: what was decided and why.
- Next steps: the concrete next actions, in order.
- Blockers: anything waiting on the user or on something external.

Keep each to a few lines. Never include secrets.
`;

export const GEMINI_COMMAND = `description = "Write the narrative part of the session handoff"
prompt = """
Write what the next session needs. Run handoff write --section "Decisions", "Next steps" and "Blockers" (one call each) with a few short lines. Never include secrets.
"""
`;

export interface Plan {
  file: string;
  before: string | null;
  after: string;
}

export function plan(root: string, agent: Agent, prefix: string): Plan {
  const file = join(root, settingsFile(agent));
  const before = existsSync(file) ? readFileSync(file, "utf8") : null;
  return { file, before, after: merge(before, agent, prefix) };
}

export function apply(root: string, agent: Agent, p: Plan, team: boolean): string[] {
  const done: string[] = [];
  mkdirSync(dirname(p.file), { recursive: true });
  if (p.before !== null) {
    copyFileSync(p.file, `${p.file}.bak`);
    done.push(`backup ${p.file}.bak`);
  }
  writeFileSync(p.file, p.after);
  done.push(`wrote ${p.file}`);
  const cmd =
    agent === "claude"
      ? [".claude/commands/handoff.md", COMMAND]
      : agent === "gemini"
        ? [".gemini/commands/handoff.toml", GEMINI_COMMAND]
        : null;
  if (cmd && !existsSync(join(root, cmd[0] as string))) {
    mkdirSync(dirname(join(root, cmd[0] as string)), { recursive: true });
    writeFileSync(join(root, cmd[0] as string), cmd[1] as string);
    done.push(`wrote ${join(root, cmd[0] as string)}`);
  }
  const ignore = join(root, ".gitignore");
  const current = existsSync(ignore) ? readFileSync(ignore, "utf8") : "";
  if (!team && !/^\.handoffs\/?$/m.test(current)) {
    writeFileSync(ignore, `${current}${current && !current.endsWith("\n") ? "\n" : ""}.handoffs/\n`);
    done.push("added .handoffs/ to .gitignore");
  }
  return done;
}

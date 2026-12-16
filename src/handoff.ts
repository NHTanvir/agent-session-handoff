import type { Facts } from "./facts.ts";
import type { Agent } from "./types.ts";

export const SECTIONS = [
  "Goal",
  "Done",
  "Commands",
  "Open todos",
  "Decisions",
  "Next steps",
  "Blockers",
] as const;
export type Section = (typeof SECTIONS)[number];
export const AGENT_SECTIONS: Section[] = ["Decisions", "Next steps", "Blockers"];

export interface Meta {
  date: string;
  agent: Agent;
  session: string;
  branch: string;
  head: string;
  trigger: "precompact" | "session-end" | "manual";
  files_changed: number;
  failed_commands: number;
}

export interface Handoff {
  meta: Meta;
  sections: Partial<Record<Section, string>>;
}

export class HandoffError extends Error {}

export function render(h: Handoff): string {
  const m = h.meta;
  const front = [
    "---",
    `date: ${m.date}`,
    `agent: ${m.agent}`,
    `session: ${m.session}`,
    `branch: ${JSON.stringify(m.branch)}`,
    `head: ${m.head}`,
    `trigger: ${m.trigger}`,
    `files_changed: ${m.files_changed}`,
    `failed_commands: ${m.failed_commands}`,
    "---",
    "",
  ];
  const body = SECTIONS.flatMap((s) =>
    h.sections[s]?.trim() ? [`## ${s}`, "", (h.sections[s] as string).trim(), ""] : [],
  );
  return `${[...front, ...body].join("\n").trimEnd()}\n`;
}

export function parse(source: string): Handoff {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  if (lines[0] !== "---") throw new HandoffError("a handoff starts with --- front matter");
  const end = lines.indexOf("---", 1);
  if (end === -1) throw new HandoffError("front matter is not closed");
  const raw: Record<string, string> = {};
  for (const line of lines.slice(1, end)) {
    const i = line.indexOf(":");
    if (i > 0) raw[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  for (const key of ["date", "agent", "session", "trigger"])
    if (!raw[key]) throw new HandoffError(`front matter is missing "${key}"`);
  if (!["claude", "codex", "gemini"].includes(raw.agent as string))
    throw new HandoffError(`unknown agent "${raw.agent}"`);
  const branch = raw.branch?.startsWith('"') ? (JSON.parse(raw.branch) as string) : (raw.branch ?? "");
  const meta: Meta = {
    date: raw.date as string,
    agent: raw.agent as Agent,
    session: raw.session as string,
    branch,
    head: raw.head ?? "",
    trigger: raw.trigger as Meta["trigger"],
    files_changed: Number(raw.files_changed ?? 0),
    failed_commands: Number(raw.failed_commands ?? 0),
  };
  const sections: Partial<Record<Section, string>> = {};
  let current: Section | null = null;
  let buf: string[] = [];
  const flush = () => {
    if (current) sections[current] = buf.join("\n").trim();
  };
  for (const line of lines.slice(end + 1)) {
    const m = /^## (.+)$/.exec(line);
    if (m && (SECTIONS as readonly string[]).includes(m[1] as string)) {
      flush();
      current = m[1] as Section;
      buf = [];
    } else buf.push(line);
  }
  flush();
  return { meta, sections };
}

export function fromFacts(facts: Facts, meta: Meta, diffStat: string, status: string[]): Handoff {
  const done = [
    ...facts.files.map((f) => `- ${f}`),
    ...(status.length
      ? ["", `git status (${status.length} entries):`, ...status.slice(0, 15).map((s) => `    ${s}`)]
      : []),
    ...(diffStat ? ["", `diff: ${diffStat}`] : []),
  ];
  return {
    meta,
    sections: {
      Goal: [
        facts.goal,
        ...(facts.asks.length > 1 ? ["", "Latest asks:", ...facts.asks.map((a) => `- ${a}`)] : []),
      ].join("\n"),
      Done: done.join("\n"),
      Commands: [
        ...facts.failed.map((f) => `- FAILED \`${f.command}\`${f.output ? `: ${f.output}` : ""}`),
        ...(facts.commands ? [`- ${facts.commands} shell command(s) run in total`] : []),
      ].join("\n"),
      "Open todos": facts.todos.map((t) => `- ${t}`).join("\n"),
    },
  };
}

import { AGENT_SECTIONS, type Handoff, SECTIONS, type Section } from "./handoff.ts";
import type { Agent } from "./types.ts";

export const CAP = 8 * 1024;

const PRIORITY: Section[] = ["Next steps", "Blockers", "Decisions", "Open todos", "Goal", "Commands", "Done"];

export function age(date: string, now = Date.now()): string {
  const t = Date.parse(date.replace(/T(\d{2})-(\d{2})-(\d{2})/, "T$1:$2:$3"));
  if (Number.isNaN(t)) return "unknown";
  const s = Math.max(0, Math.floor((now - t) / 1000));
  return s < 90
    ? `${s}s`
    : s < 5400
      ? `${Math.round(s / 60)}m`
      : s < 129_600
        ? `${Math.round(s / 3600)}h`
        : `${Math.round(s / 86_400)}d`;
}

/** The handoff as one block within 8 KB. Agent-written sections win; the file list is trimmed first. */
export function block(h: Handoff, source: string, now = Date.now(), cap = CAP): string {
  const open = `<handoff source="${source}" age="${age(h.meta.date, now)}" branch="${h.meta.branch}" agent="${h.meta.agent}">\n`;
  const close = `\n</handoff>\nThis is a summary of an earlier session. Verify it against \`git status\` and the files before acting on it.`;
  const kept = new Map<Section, string>();
  let used = Buffer.byteLength(open + close);
  for (const name of PRIORITY) {
    const text = h.sections[name];
    if (!text?.trim()) continue;
    const room = cap - used - Buffer.byteLength(`## ${name}\n\n`) - 40;
    if (room < 80) continue;
    const body =
      Buffer.byteLength(text) > room
        ? `${Buffer.from(text).subarray(0, room).toString("utf8").replace(/�$/, "")}\n…(truncated)`
        : text;
    kept.set(name, body);
    used += Buffer.byteLength(`## ${name}\n\n${body}\n\n`);
  }
  const body = SECTIONS.filter((s) => kept.has(s))
    .map((s) => `## ${s}\n\n${kept.get(s)}`)
    .join("\n\n");
  return `${open}${body}${close}`;
}

export function output(agent: Agent, context: string): string {
  void agent;
  return JSON.stringify({
    hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: context },
  });
}

export const writableSections = AGENT_SECTIONS;

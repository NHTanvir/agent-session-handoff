import { redact } from "./redact.ts";
import type { Event } from "./types.ts";

export interface Facts {
  goal: string;
  asks: string[];
  files: string[];
  failed: { command: string; output: string }[];
  commands: number;
  todos: string[];
}

const EDITS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);
const clean = (s: string): string =>
  s
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "")
    .replace(/\s+/g, " ")
    .trim();

export function extractFacts(events: Event[]): Facts {
  const asks = events
    .filter((e): e is Extract<Event, { kind: "user" }> => e.kind === "user")
    .map((e) => clean(e.text))
    .filter((t) => t && !t.startsWith("<command-") && !t.startsWith("<local-command") && !t.startsWith("Caveat:"));
  const files = new Set<string>();
  const byId = new Map<string, Extract<Event, { kind: "tool" }>>();
  let commands = 0;
  let todos: string[] = [];
  for (const e of events) {
    if (e.kind !== "tool") continue;
    byId.set(e.id, e);
    const file = e.input.file_path ?? e.input.notebook_path;
    if (EDITS.has(e.name) && typeof file === "string") files.add(file);
    if (e.name === "Bash") commands += 1;
    if (e.name === "TodoWrite" && Array.isArray(e.input.todos)) {
      todos = (e.input.todos as { content?: string; status?: string }[])
        .filter((t) => t.status !== "completed")
        .map((t) => `${t.status === "in_progress" ? "[~]" : "[ ]"} ${t.content ?? ""}`);
    }
  }
  const failed: Facts["failed"] = [];
  for (const e of events) {
    if (e.kind !== "result" || !e.error) continue;
    const call = byId.get(e.id);
    if (call?.name === "Bash" && typeof call.input.command === "string")
      failed.push({ command: call.input.command.slice(0, 200), output: clean(e.text).slice(0, 160) });
  }
  return {
    goal: (asks[0] ?? "").slice(0, 300),
    asks: asks.slice(-3).map((a) => a.slice(0, 300)),
    files: [...files],
    failed: failed.slice(-10),
    commands,
    todos,
  };
}

export const safe = (facts: Facts): Facts => JSON.parse(redact(JSON.stringify(facts))) as Facts;

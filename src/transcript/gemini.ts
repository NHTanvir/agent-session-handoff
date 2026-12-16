import type { Event } from "../types.ts";

const SHELL = new Set(["run_shell_command"]);
const EDIT = new Set(["write_file", "replace"]);

/** Gemini CLI session JSON: { messages: [{ type, content, toolCalls: [{ name, args, status }] }] }. */
export function parseGemini(source: string): Event[] {
  let data: { messages?: Record<string, unknown>[] };
  try {
    data = JSON.parse(source);
  } catch {
    return [];
  }
  const events: Event[] = [];
  let n = 0;
  for (const m of data.messages ?? []) {
    if (m.type === "user") {
      const c = m.content;
      events.push({
        kind: "user",
        text:
          typeof c === "string"
            ? c
            : Array.isArray(c)
              ? c.map((x) => (x as { text?: string }).text ?? "").join("\n")
              : "",
      });
    }
    for (const call of (m.toolCalls as Record<string, unknown>[] | undefined) ?? []) {
      const id = String(call.id ?? `g${n++}`);
      const args = (call.args as Record<string, unknown>) ?? {};
      const name = SHELL.has(String(call.name))
        ? "Bash"
        : EDIT.has(String(call.name))
          ? "Edit"
          : String(call.name);
      events.push({
        kind: "tool",
        id,
        name,
        input: { ...args, file_path: args.file_path ?? args.absolute_path },
      });
      events.push({
        kind: "result",
        id,
        error: call.status === "error" || call.status === "failed",
        text: "",
      });
    }
  }
  return events;
}

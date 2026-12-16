import type { Event } from "../types.ts";

/** Codex rollout JSONL: response_item function calls and outputs, event_msg user messages. Tolerant of other line types. */
export function parseCodex(source: string): Event[] {
  const events: Event[] = [];
  for (const line of source.split("\n")) {
    if (!line.trim()) continue;
    let row: { type?: string; payload?: Record<string, unknown> };
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    const p = row.payload;
    if (!p) continue;
    if (row.type === "event_msg" && p.type === "user_message" && typeof p.message === "string")
      events.push({ kind: "user", text: p.message });
    else if (row.type === "response_item" && p.type === "function_call") {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(String(p.arguments ?? "{}"));
      } catch {
        args = {};
      }
      const command = Array.isArray(args.command)
        ? args.command.join(" ")
        : typeof args.command === "string"
          ? args.command
          : typeof args.cmd === "string"
            ? args.cmd
            : undefined;
      const shell = p.name === "shell" || p.name === "exec_command" || p.name === "local_shell";
      events.push({
        kind: "tool",
        id: String(p.call_id ?? ""),
        name: shell ? "Bash" : p.name === "apply_patch" ? "Edit" : String(p.name),
        input: shell
          ? { command }
          : { ...args, file_path: typeof args.path === "string" ? args.path : undefined },
      });
    } else if (row.type === "response_item" && p.type === "custom_tool_call" && p.name === "apply_patch") {
      const files = [...String(p.input ?? "").matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm)].map(
        (m) => m[1] as string,
      );
      for (const f of files)
        events.push({ kind: "tool", id: String(p.call_id ?? ""), name: "Edit", input: { file_path: f } });
    } else if (
      row.type === "response_item" &&
      (p.type === "function_call_output" || p.type === "custom_tool_call_output")
    ) {
      const output = String(p.output ?? "");
      let exit: number | undefined;
      try {
        exit = (JSON.parse(output) as { metadata?: { exit_code?: number } }).metadata?.exit_code;
      } catch {
        exit = /exit code:?\s*(\d+)/i.exec(output)?.[1]
          ? Number(/exit code:?\s*(\d+)/i.exec(output)?.[1])
          : undefined;
      }
      events.push({
        kind: "result",
        id: String(p.call_id ?? ""),
        error: exit !== undefined && exit !== 0,
        text: output,
      });
    }
  }
  return events;
}

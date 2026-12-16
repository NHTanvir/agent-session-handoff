import type { Event } from "../types.ts";

function text(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content))
    return content
      .map((c) =>
        typeof c === "string"
          ? c
          : typeof (c as { text?: unknown }).text === "string"
            ? (c as { text: string }).text
            : "",
      )
      .join("\n");
  return "";
}

/** Claude Code JSONL: user/assistant lines with message.content blocks. Unknown line types are skipped. */
export function parseClaude(source: string): Event[] {
  const events: Event[] = [];
  for (const line of source.split("\n")) {
    if (!line.trim()) continue;
    let row: { type?: string; message?: { content?: unknown }; isMeta?: boolean };
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    const content = row.message?.content;
    if (row.type === "user" && !row.isMeta) {
      if (typeof content === "string") events.push({ kind: "user", text: content });
      else if (Array.isArray(content)) {
        for (const block of content as Record<string, unknown>[]) {
          if (block.type === "tool_result")
            events.push({
              kind: "result",
              id: String(block.tool_use_id ?? ""),
              error: block.is_error === true,
              text: text(block.content),
            });
          else if (block.type === "text" && typeof block.text === "string")
            events.push({ kind: "user", text: block.text });
        }
      }
    } else if (row.type === "assistant" && Array.isArray(content)) {
      for (const block of content as Record<string, unknown>[]) {
        if (block.type === "tool_use")
          events.push({
            kind: "tool",
            id: String(block.id ?? ""),
            name: String(block.name ?? ""),
            input: (block.input as Record<string, unknown>) ?? {},
          });
      }
    }
  }
  return events;
}

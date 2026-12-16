export type Agent = "claude" | "codex" | "gemini";

export type Event =
  | { kind: "user"; text: string }
  | { kind: "tool"; id: string; name: string; input: Record<string, unknown> }
  | { kind: "result"; id: string; error: boolean; text: string };

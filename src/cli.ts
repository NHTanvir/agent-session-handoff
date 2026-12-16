import { existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { diff } from "./diff.ts";
import { extractFacts, safe } from "./facts.ts";
import { gitFacts, slug, toplevel } from "./git.ts";
import { AGENT_SECTIONS, fromFacts, type Handoff, type Meta, render, type Section } from "./handoff.ts";
import { apply, plan } from "./init.ts";
import { block, output } from "./inject.ts";
import { redact } from "./redact.ts";
import { latest, list, prune, save } from "./store.ts";
import { parseClaude } from "./transcript/claude.ts";
import { parseCodex } from "./transcript/codex.ts";
import { parseGemini } from "./transcript/gemini.ts";
import type { Agent } from "./types.ts";

export interface Io {
  out(text: string): void;
  err(text: string): void;
  cwd: string;
  readStdin(): string;
}

export const COMMANDS: [string, string][] = [
  [
    "hook --agent <claude|codex|gemini> --event <precompact|session-end|session-start>",
    "Hook entry point; reads JSON on stdin",
  ],
  [
    'write --section "<Decisions|Next steps|Blockers>" --text "..." [--stdin]',
    "Add the agent-written narrative to the latest handoff",
  ],
  ["show [--branch B]", "Print the latest handoff"],
  ["list", "List handoffs"],
  ["search <text>", "Substring search over front matter and body"],
  ["prune --keep N", "Keep the newest N handoffs per branch"],
  [
    "init --agent <claude|codex|gemini> [--team] [--yes]",
    "Install hooks and the /handoff command (diff first)",
  ],
];

const OPTIONS = {
  agent: { type: "string" },
  event: { type: "string" },
  section: { type: "string" },
  text: { type: "string" },
  stdin: { type: "boolean" },
  branch: { type: "string" },
  keep: { type: "string" },
  team: { type: "boolean" },
  yes: { type: "boolean" },
  command: { type: "string" },
  help: { type: "boolean", short: "h" },
} as const;

class UsageError extends Error {}

export const help = (): string =>
  [
    "Usage: handoff <command>",
    "",
    ...COMMANDS.map(([u, d]) => `  ${u.padEnd(84)} ${d}`),
    "",
    "Exit codes: 0 ok, 1 no handoff found, 2 usage",
  ].join("\n");

const PARSERS = { claude: parseClaude, codex: parseCodex, gemini: parseGemini };

async function build(
  agent: Agent,
  trigger: Meta["trigger"],
  input: { cwd?: string; session_id?: string; transcript_path?: string },
  cwd: string,
): Promise<{ root: string; handoff: Handoff }> {
  const dir = input.cwd ?? cwd;
  const git = await gitFacts(dir);
  const root = git.inRepo ? await toplevel(dir) : dir;
  let events: ReturnType<(typeof PARSERS)[Agent]> = [];
  if (input.transcript_path && existsSync(input.transcript_path)) {
    try {
      events = PARSERS[agent](readFileSync(input.transcript_path, "utf8"));
    } catch {
      events = [];
    }
  }
  const facts = safe(extractFacts(events));
  if (events.length === 0 && git.status.length > 0) facts.files = git.status.map((s) => s.slice(3));
  const meta: Meta = {
    date: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
    agent,
    session: input.session_id ?? "manual",
    branch: git.branch,
    head: git.head,
    trigger,
    files_changed: facts.files.length,
    failed_commands: facts.failed.length,
  };
  return { root, handoff: fromFacts(facts, meta, git.diffStat, git.status.map(redact)) };
}

export async function main(argv: string[], io: Io): Promise<number> {
  try {
    return await run(argv, io);
  } catch (error) {
    io.err(`error: ${(error as Error).message}`);
    return 2;
  }
}

async function run(argv: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: OPTIONS,
    allowPositionals: true,
    strict: true,
  });
  const [command, ...rest] = positionals;
  if (values.help || !command) {
    io.out(help());
    return command || values.help ? 0 : 2;
  }
  const git = await gitFacts(io.cwd);
  const root = git.inRepo ? await toplevel(io.cwd) : io.cwd;
  const branch = values.branch ?? git.branch;

  switch (command) {
    case "hook": {
      const agent = values.agent as Agent;
      const event = values.event;
      if (
        !["claude", "codex", "gemini"].includes(agent) ||
        !["precompact", "session-end", "session-start"].includes(event ?? "")
      )
        throw new UsageError(
          "usage: handoff hook --agent <claude|codex|gemini> --event <precompact|session-end|session-start>",
        );
      try {
        const input = JSON.parse(io.readStdin() || "{}") as {
          cwd?: string;
          session_id?: string;
          transcript_path?: string;
          source?: string;
        };
        if (event === "session-start") {
          const dir = input.cwd ?? io.cwd;
          const g = await gitFacts(dir);
          const top = g.inRepo ? await toplevel(dir) : dir;
          const found = latest(top, g.branch);
          const wanted =
            agent === "gemini" ? ["startup", "resume", "clear"] : ["startup", "resume", "compact"];
          if (found && (input.source === undefined || wanted.includes(input.source)))
            io.out(output(agent, block(found.handoff, found.file.replace(`${top}/`, ""))));
          return 0;
        }
        const built = await build(
          agent,
          event === "precompact" ? "precompact" : "session-end",
          input,
          io.cwd,
        );
        const existing = latest(built.root, built.handoff.meta.branch);
        if (existing && existing.handoff.meta.session === built.handoff.meta.session) {
          for (const s of AGENT_SECTIONS)
            if (existing.handoff.sections[s]) built.handoff.sections[s] = existing.handoff.sections[s];
        }
        save(built.root, built.handoff);
      } catch (error) {
        io.err(`handoff hook: ${(error as Error).message}`);
      }
      return 0;
    }
    case "write": {
      const section = values.section as Section | undefined;
      if (!section || !AGENT_SECTIONS.includes(section))
        throw new UsageError(`--section must be one of: ${AGENT_SECTIONS.join(", ")}`);
      const text = redact((values.stdin ? io.readStdin() : (values.text ?? "")).trim());
      if (!text) throw new UsageError("nothing to write: pass --text or --stdin");
      let target = latest(root, branch);
      if (!target) {
        const built = await build("claude", "manual", {}, io.cwd);
        built.handoff.meta.agent = (values.agent as Agent | undefined) ?? "claude";
        save(built.root, built.handoff);
        target = latest(root, branch);
      }
      if (!target) throw new Error("could not create a handoff");
      const h = target.handoff;
      h.sections[section] = h.sections[section] ? `${h.sections[section]}\n${text}` : text;
      save(root, h);
      io.out(`updated ${section} in ${target.file}`);
      return 0;
    }
    case "show": {
      const found = latest(root, branch);
      if (!found) {
        io.err(`no handoff for branch ${branch || "(none)"}`);
        return 1;
      }
      io.out(render(found.handoff).trimEnd());
      return 0;
    }
    case "list": {
      const all = list(root);
      if (all.length === 0) {
        io.out("no handoffs");
        return 1;
      }
      for (const { file, handoff: h } of all)
        io.out(
          `${h.meta.date}  ${h.meta.agent.padEnd(6)} ${h.meta.branch || "-"}  ${h.meta.files_changed} files, ${h.meta.failed_commands} failed  ${file.replace(`${root}/`, "")}`,
        );
      return 0;
    }
    case "search": {
      const needle = rest.join(" ").toLowerCase();
      if (!needle) throw new UsageError("usage: handoff search <text>");
      const hits = list(root).filter((e) => render(e.handoff).toLowerCase().includes(needle));
      for (const e of hits)
        io.out(`${e.file.replace(`${root}/`, "")}  (${e.handoff.meta.branch}, ${e.handoff.meta.date})`);
      return hits.length ? 0 : 1;
    }
    case "prune": {
      const keep = Number(values.keep ?? 20);
      if (!Number.isInteger(keep) || keep < 1)
        throw new UsageError("--keep must be a whole number of at least 1");
      const removed = prune(root, keep);
      io.out(
        removed.length
          ? removed.map((f) => `removed ${f.replace(`${root}/`, "")}`).join("\n")
          : `nothing to prune (keeping ${keep} per branch)`,
      );
      return 0;
    }
    case "init": {
      const agent = values.agent as Agent | undefined;
      if (!agent || !["claude", "codex", "gemini"].includes(agent))
        throw new UsageError("init needs --agent claude|codex|gemini");
      const p = plan(root, agent, values.command ?? "handoff");
      if (p.before === p.after) {
        io.out(`${p.file}: hooks already installed`);
        return 0;
      }
      io.out(diff(p.before, p.after, p.file));
      if (!values.yes) {
        io.out("\nNothing written. Run again with --yes to apply (an existing file is backed up to .bak).");
        return 0;
      }
      for (const line of apply(root, agent, p, values.team ?? false)) io.out(line);
      if (agent === "gemini") io.out("Gemini ends sessions best-effort: run /handoff before you exit.");
      return 0;
    }
    default:
      throw new UsageError(`unknown command "${command}". Run handoff --help`);
  }
}

export { slug };

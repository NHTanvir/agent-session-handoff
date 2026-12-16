# agent-session-handoff: Claude Code, Codex and Gemini CLI session handoff and compaction recovery

```
handoff init --agent claude        # PreCompact + SessionEnd + SessionStart hooks, /handoff command, .gitignore
handoff show                       # the latest handoff for this branch
handoff write --section "Next steps" --text "wire the retry config"
```

Plain Markdown files in `.handoffs/<branch>/`, one bundled Node script, no database, no daemon, no model calls.

- **Facts are automatic.** `PreCompact` and `SessionEnd` read the transcript and git: files touched, failed commands, open todos, last asks, branch, HEAD, diff stat. If the transcript cannot be parsed, git facts are used.
- **Narrative is the agent's.** `/handoff` makes the agent run `handoff write --section Decisions|"Next steps"|Blockers`.
- **Restores itself.** `SessionStart` (`startup`, `resume`, `compact`; Gemini: `startup`, `resume`, `clear`) injects the latest handoff for the current branch as `additionalContext`, capped at 8 KB (agent-written sections kept first), with a reminder to verify against `git status`.
- One format for all three agents, so you can start in Claude and resume in Codex. Secrets are redacted (`[REDACTED:github-token]`). `.handoffs/` is git-ignored unless you pass `--team`.

Commands: `hook`, `write`, `show`, `list`, `search`, `prune --keep N`, `init`. Exit codes: 0 ok, 1 no handoff, 2 usage.

## Limits

- The Claude transcript parser follows Claude Code's JSONL; the Codex and Gemini parsers were written from documented formats and are tolerant of unknown lines, but were not run against real sessions.
- Gemini's `SessionEnd` is best-effort: run `/handoff` before exiting.

MIT licensed.

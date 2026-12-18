# harness

A small coding agent for the terminal, built from scratch: a model, a tool loop, permission prompts and saved sessions. About 1,000 lines of TypeScript, no framework.

```
› add a --json flag to the export command
✻ The export command lives in src/cli.ts; I'll read it first…
● read_file(src/cli.ts)
  ⎿      1	import { parseArgs } from "node:util";
● edit_file(src/cli.ts)
  Allow edit_file: src/cli.ts? [y]es / [n]o / [a]lways: y
● bash(npm test)
  ⎿ # pass 14
Added --json to export (src/cli.ts:42) and a test for it. All 14 tests pass.
```

## How it works

```
user message ─▶ model ─┬─ text only ──────────────▶ done
                       └─ tool calls ─▶ validate ─▶ permission ─▶ run ─▶ results ─┐
                          ▲                                                       │
                          └───────────────────────────────────────────────────────┘
```

| File | What it does |
|---|---|
| `src/agent.ts` | The loop: call the model, validate each tool call with zod, check permission, run it, send results back. Stops on done, refusal, truncation, Ctrl+C or 100 steps. |
| `src/providers/anthropic.ts` | Claude over the Messages API: streaming, adaptive thinking (summaries shown dimmed), prompt caching, eager tool-input streaming, server-side refusal fallback. History is append-only. |
| `src/providers/openai.ts` | Any OpenAI-compatible endpoint: Groq, OpenAI, OpenRouter, Ollama, LM Studio. |
| `src/tools/` | `read_file`, `write_file`, `edit_file` (exact-string replace), `bash`, `glob`, `grep`. |
| `src/prompt.ts` | System prompt + `HARNESS.md` / `CLAUDE.md` / `AGENTS.md` from `~/.harness/` and the project root. |
| `src/session.ts` | Sessions saved to `~/.harness/sessions/` after every step. |

Each provider keeps history in its own native format, so nothing provider-specific (thinking blocks, tool-call ids) is lost converting between them.

### Safety rules

- Writes and edits are confined to the directory you start in, and a file must be read before it can be edited or overwritten.
- Reads inside the project and read-only shell commands (`ls`, `cat`, `git status`, … with no `;`, `|`, `>` or `$()`) run without asking. Everything else asks: **y**es, **n**o, or **a**lways for that tool this session.
- `--mode auto-edit` lets edits through but still asks for shell commands. `--yolo` never asks.
- Ctrl+C stops the turn and kills the running command's whole process group.

## Use

```bash
npm install && npm run build
npm link                     # puts `harness` on your PATH

export ANTHROPIC_API_KEY=...  # or: export GROQ_API_KEY=...
cd ~/some/project
harness                       # REPL
harness "explain src/index.ts"   # start the REPL with a first prompt
harness -p "run the tests and fix failures" --mode auto-edit   # one-shot
harness --provider groq
harness --provider openai --model llama3.1 # with OPENAI_BASE_URL=http://localhost:11434/v1 for Ollama
harness --resume last         # continue the last session in this directory
```

Options: `--model`, `--effort low|medium|high|xhigh|max` (Claude), `--mode ask|auto-edit|yolo`, `--sessions`.
REPL: `/clear`, `/usage`, `/mode <m>`, `/help`, `/exit`.

Default models: `claude-opus-5-5` (Anthropic), `openai/gpt-oss-120b` (Groq). Override with `--model` or `$HARNESS_MODEL`.

## Develop

```bash
npm run dev -- "prompt"   # run from source with tsx
npm test                  # tool + agent-loop tests (fake provider, no API calls)
npm run typecheck
```

## Ideas for next

- Context compaction when the conversation gets long
- Sub-agents (a `task` tool that runs a fresh Agent and returns its summary)
- Hooks (run a script before/after tool calls)
- MCP client, so any MCP server's tools show up
- Slash commands / skills loaded from markdown files
- Diff preview in the edit permission prompt

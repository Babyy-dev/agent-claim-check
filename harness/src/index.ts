#!/usr/bin/env node
import readline from "node:readline/promises";
import { parseArgs } from "node:util";
import { Agent, type Answer, type PermissionMode, type UI } from "./agent.js";
import { buildSystemPrompt } from "./prompt.js";
import { AnthropicProvider } from "./providers/anthropic.js";
import { OpenAICompatProvider } from "./providers/openai.js";
import type { Provider } from "./providers/types.js";
import { listSessions, loadSession, newSessionId, saveSession } from "./session.js";

const c = {
  dim: (s: string) => `\x1b[2m${s}\x1b[22m`,
  cyan: (s: string) => `\x1b[36m${s}\x1b[39m`,
  red: (s: string) => `\x1b[31m${s}\x1b[39m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[39m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[22m`,
};

const HELP = `harness: a small coding agent for your terminal

Usage: harness [options] [prompt]

  -p, --print <prompt>   run one prompt non-interactively and exit
  --provider <name>      anthropic (default) | groq | openai
  --model <id>           model id (default per provider, or $HARNESS_MODEL)
  --effort <level>       Claude effort: low | medium | high (default) | xhigh | max
  --mode <mode>          ask (default) | auto-edit | yolo
  --yolo                 same as --mode yolo: never ask permission
  --resume <id|last>     continue a saved session
  --sessions             list saved sessions
  -h, --help

REPL commands: /help /clear /usage /mode <m> /exit
Keys: Ctrl+C stops the current turn; Ctrl+C twice at the prompt exits.`;

function makeProvider(name: string, model: string | undefined, effort: string): Provider {
  const m = model ?? process.env.HARNESS_MODEL;
  switch (name) {
    case "anthropic":
      return new AnthropicProvider(m ?? "claude-opus-5-5", effort as "high");
    case "groq":
      if (!process.env.GROQ_API_KEY) throw new Error("Set GROQ_API_KEY to use --provider groq");
      return new OpenAICompatProvider("groq", m ?? "openai/gpt-oss-120b", {
        apiKey: process.env.GROQ_API_KEY,
        baseURL: "https://api.groq.com/openai/v1",
      });
    case "openai":
      if (!m) throw new Error("--provider openai needs --model (or $HARNESS_MODEL)");
      return new OpenAICompatProvider("openai", m, {
        apiKey: process.env.OPENAI_API_KEY ?? "none", // local servers (Ollama, LM Studio) ignore the key
        baseURL: process.env.OPENAI_BASE_URL,
      });
    default:
      throw new Error(`Unknown provider "${name}"`);
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      print: { type: "string", short: "p" },
      provider: { type: "string", default: "anthropic" },
      model: { type: "string" },
      effort: { type: "string", default: "high" },
      mode: { type: "string", default: "ask" },
      yolo: { type: "boolean" },
      resume: { type: "string" },
      sessions: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return console.log(HELP);
  if (values.sessions) {
    for (const s of listSessions().slice(0, 30)) console.log(`${s.id}  ${c.dim(s.provider + "/" + s.model)}  ${s.title}`);
    return;
  }

  const root = process.cwd();
  const mode = (values.yolo ? "yolo" : values.mode) as PermissionMode;
  if (!["ask", "auto-edit", "yolo"].includes(mode)) throw new Error(`Unknown mode "${mode}"`);
  if (!["low", "medium", "high", "xhigh", "max"].includes(values.effort!)) throw new Error(`Unknown effort "${values.effort}"`);

  const resumed = values.resume ? loadSession(values.resume, root) : null;
  if (values.resume && !resumed) throw new Error(`No session "${values.resume}" for ${root}`);
  const provider = makeProvider(resumed?.provider ?? values.provider!, values.model ?? resumed?.model, values.effort!);
  if (resumed) provider.importHistory(resumed.history);

  const session = { id: resumed?.id ?? newSessionId(), title: resumed?.title ?? "" };
  const save = () =>
    saveSession({
      id: session.id,
      provider: provider.name,
      model: provider.model,
      root,
      updatedAt: new Date().toISOString(),
      title: session.title,
      history: provider.exportHistory(),
    });

  const oneShot = values.print ?? (positionals.length && !process.stdin.isTTY ? positionals.join(" ") : undefined);
  const rl = oneShot === undefined ? readline.createInterface({ input: process.stdin, output: process.stdout }) : null;

  // --- terminal rendering ---
  let last: "text" | "thinking" | "tool" | null = null;
  const out = (s: string) => process.stdout.write(s);
  const ui: UI = {
    text(d) {
      if (last !== "text") out(last ? "\n" : "");
      last = "text";
      out(d);
    },
    thinking(d) {
      if (last !== "thinking") out((last ? "\n" : "") + c.dim("✻ "));
      last = "thinking";
      out(c.dim(d));
    },
    toolStart(name, summary) {
      out(`${last ? "\n" : ""}${c.cyan("●")} ${c.bold(name)}${summary ? c.dim(`(${summary.length > 120 ? summary.slice(0, 120) + "…" : summary})`) : ""}\n`);
      last = "tool";
    },
    toolEnd(output, isError) {
      const lines = output.split("\n");
      const shown = lines.slice(0, 4).map((l) => "  ⎿ " + (l.length > 160 ? l.slice(0, 160) + "…" : l)).join("\n");
      const more = lines.length > 4 ? c.dim(`\n    … ${lines.length - 4} more lines`) : "";
      out((isError ? c.red(shown) : c.dim(shown)) + more + "\n");
      last = "tool";
    },
    notice(msg) {
      out(`\n${c.yellow(msg)}\n`);
      last = null;
    },
    async ask(q): Promise<Answer> {
      if (!rl) {
        out(c.yellow(`  denied (non-interactive; use --mode auto-edit or --yolo): ${q}\n`));
        return "no";
      }
      for (;;) {
        const a = (await rl.question(c.yellow(`  ${q} [y]es / [n]o / [a]lways: `))).trim().toLowerCase();
        if (a === "y" || a === "yes" || a === "") return "yes";
        if (a === "n" || a === "no") return "no";
        if (a === "a" || a === "always") return "always";
      }
    },
  };

  const agent = new Agent(provider, ui, buildSystemPrompt(root), root, mode);
  let controller: AbortController | null = null;

  const runTurn = async (text: string) => {
    if (!session.title) session.title = text.slice(0, 60).replace(/\s+/g, " ");
    controller = new AbortController();
    last = null;
    try {
      await agent.run(text, controller.signal, save);
    } catch (e) {
      if (controller.signal.aborted) ui.notice("interrupted");
      else ui.notice(`error: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      controller = null;
      save();
      out("\n");
    }
  };

  if (oneShot !== undefined) {
    process.on("SIGINT", () => controller?.abort());
    await runTurn(oneShot);
    const u = provider.usage;
    process.stderr.write(`usage: input ${u.inputTokens} output ${u.outputTokens} cache_read ${u.cacheReadTokens} cache_write ${u.cacheWriteTokens}\n`);
    return;
  }

  const r = rl!;
  let lastSigint = 0;
  r.on("SIGINT", () => {
    if (controller) return controller.abort();
    if (Date.now() - lastSigint < 1500) {
      r.close();
      process.exit(0);
    }
    lastSigint = Date.now();
    out(c.dim("\n(press Ctrl+C again to exit)\n"));
    r.prompt();
  });

  console.log(
    `${c.bold("harness")} ${c.dim(`${provider.name}/${provider.model} · mode ${agent.mode} · ${root}`)}` +
      (resumed ? c.dim(`\nresumed ${resumed.id}`) : "") +
      c.dim("\n/help for commands\n"),
  );
  if (positionals.length) await runTurn(positionals.join(" "));

  for (;;) {
    let line: string;
    try {
      line = (await r.question(c.cyan("› "))).trim();
    } catch {
      break; // stdin closed
    }
    if (!line) continue;
    if (line.startsWith("/")) {
      const [cmd, arg] = line.split(/\s+/, 2);
      if (cmd === "/exit" || cmd === "/quit") break;
      else if (cmd === "/help") console.log(HELP);
      else if (cmd === "/clear") {
        provider.clear();
        Object.assign(session, { id: newSessionId(), title: "" });
        console.log(c.dim("new conversation"));
      } else if (cmd === "/usage") {
        const u = provider.usage;
        console.log(c.dim(`input ${u.inputTokens} · output ${u.outputTokens} · cache read ${u.cacheReadTokens} · cache write ${u.cacheWriteTokens} tokens`));
      } else if (cmd === "/mode" && ["ask", "auto-edit", "yolo"].includes(arg ?? "")) {
        agent.mode = arg as PermissionMode;
        console.log(c.dim(`mode: ${agent.mode}`));
      } else console.log(c.dim("unknown command; /help"));
      continue;
    }
    await runTurn(line);
  }
  r.close();
}

main().catch((e) => {
  console.error(c.red(e instanceof Error ? e.message : String(e)));
  process.exit(1);
});

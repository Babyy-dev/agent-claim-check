import fs from "node:fs/promises";
import nodePath from "node:path";
import { z } from "zod";
import { defineTool, insideRoot, resolvePath, truncate, type ToolContext } from "./types.js";

const SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", ".next", ".venv", "__pycache__", "target"]);

async function* walk(dir: string, signal: AbortSignal): AsyncGenerator<string> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (signal.aborted) return;
    const p = nodePath.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) yield* walk(p, signal);
    } else if (e.isFile()) yield p;
  }
}

/** Glob -> RegExp. Supports **, *, ?, {a,b}. Matched against /-separated relative paths. */
export function globToRegExp(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") {
          i++;
          re += "(?:.*/)?";
        } else re += ".*";
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else if (c === "{") {
      const close = glob.indexOf("}", i);
      if (close === -1) re += "\\{";
      else {
        re += "(?:" + glob.slice(i + 1, close).split(",").map((s) => s.replace(/[.+^$()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*")).join("|") + ")";
        i = close;
      }
    } else re += c.replace(/[.+^$()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

function matcher(glob: string | undefined) {
  if (!glob) return () => true;
  // A pattern without "/" matches the file name at any depth, like ripgrep's --glob.
  const re = globToRegExp(glob.includes("/") ? glob : `**/${glob}`);
  return (rel: string) => re.test(rel);
}

function base(ctx: ToolContext, p?: string) {
  return resolvePath(ctx, p ?? ".");
}

export const glob = defineTool({
  name: "glob",
  description: "Find files by glob pattern, e.g. \"src/**/*.ts\" or \"*.json\". Skips node_modules, .git, build dirs.",
  schema: z.object({ pattern: z.string(), path: z.string().optional() }),
  jsonSchema: {
    type: "object",
    properties: {
      pattern: { type: "string" },
      path: { type: "string", description: "Directory to search (default: working directory)" },
    },
    required: ["pattern"],
  },
  risk: "read",
  summary: (i) => i.pattern + (i.path ? ` in ${i.path}` : ""),
  needsApproval: (i, ctx) => !insideRoot(ctx, base(ctx, i.path)),
  async run(i, ctx) {
    const dir = base(ctx, i.path);
    const match = matcher(i.pattern);
    const out: string[] = [];
    for await (const f of walk(dir, ctx.signal)) {
      const rel = nodePath.relative(dir, f).split(nodePath.sep).join("/");
      if (match(rel)) out.push(rel);
      if (out.length >= 500) break;
    }
    if (!out.length) return "No files matched.";
    return out.sort().join("\n") + (out.length >= 500 ? "\n[stopped at 500 results]" : "");
  },
});

export const grep = defineTool({
  name: "grep",
  description:
    "Search file contents with a JavaScript regular expression. Returns path:line:text. Optionally filter files with a glob.",
  schema: z.object({
    pattern: z.string(),
    path: z.string().optional(),
    glob: z.string().optional(),
    ignore_case: z.boolean().optional(),
  }),
  jsonSchema: {
    type: "object",
    properties: {
      pattern: { type: "string", description: "Regex" },
      path: { type: "string", description: "File or directory (default: working directory)" },
      glob: { type: "string", description: "Only search files matching this glob, e.g. \"*.ts\"" },
      ignore_case: { type: "boolean" },
    },
    required: ["pattern"],
  },
  risk: "read",
  summary: (i) => `/${i.pattern}/` + (i.glob ? ` ${i.glob}` : "") + (i.path ? ` in ${i.path}` : ""),
  needsApproval: (i, ctx) => !insideRoot(ctx, base(ctx, i.path)),
  async run(i, ctx) {
    const re = new RegExp(i.pattern, i.ignore_case ? "i" : "");
    const start = base(ctx, i.path);
    const st = await fs.stat(start);
    const dir = st.isDirectory() ? start : nodePath.dirname(start);
    const files = st.isDirectory() ? walk(start, ctx.signal) : (async function* () { yield start; })();
    const match = matcher(i.glob);
    const out: string[] = [];
    for await (const f of files) {
      const rel = nodePath.relative(dir, f).split(nodePath.sep).join("/");
      if (!match(rel)) continue;
      const s = await fs.stat(f);
      if (s.size > 2_000_000) continue;
      const text = await fs.readFile(f, "utf8").catch(() => "");
      if (text.includes("\0")) continue;
      text.split("\n").forEach((line, n) => {
        if (out.length < 200 && re.test(line)) out.push(`${rel}:${n + 1}:${line.slice(0, 300)}`);
      });
      if (out.length >= 200) break;
    }
    if (!out.length) return "No matches.";
    return truncate(out.join("\n")) + (out.length >= 200 ? "\n[stopped at 200 matches]" : "");
  },
});

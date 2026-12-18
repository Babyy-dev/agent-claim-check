import { spawn } from "node:child_process";
import { z } from "zod";
import { defineTool, truncate } from "./types.js";

// Commands that only read state and are safe to run without asking,
// as long as the command line has no chaining, redirection or substitution.
const READ_ONLY = [
  /^ls\b/, /^pwd$/, /^cat\b/, /^head\b/, /^tail\b/, /^wc\b/, /^which\b/, /^echo\b/,
  /^git (status|diff|log|show|branch|remote -v)\b/, /^node -v$/, /^npm (ls|-v)\b/,
];
const SHELL_META = /[;&|<>`$()\n]/;

export function isReadOnlyCommand(cmd: string) {
  const c = cmd.trim();
  return !SHELL_META.test(c) && READ_ONLY.some((r) => r.test(c));
}

export const bash = defineTool({
  name: "bash",
  description:
    "Run a shell command in the working directory with bash. Output (stdout+stderr) is returned, truncated if long. Default timeout 120s, max 600s. Does not keep state between calls; use absolute paths or `cd dir && cmd`.",
  schema: z.object({ command: z.string().min(1), timeout_ms: z.number().int().positive().max(600_000).optional() }),
  jsonSchema: {
    type: "object",
    properties: {
      command: { type: "string" },
      timeout_ms: { type: "integer", description: "Timeout in milliseconds (max 600000)" },
    },
    required: ["command"],
  },
  risk: "exec",
  summary: (i) => i.command,
  needsApproval: (i) => !isReadOnlyCommand(i.command),
  run(i, ctx) {
    return new Promise((resolve) => {
      const child = spawn("bash", ["-c", i.command], { cwd: ctx.cwd, env: process.env, detached: true });
      let out = "";
      const onData = (d: Buffer) => {
        if (out.length < 2_000_000) out += d.toString();
      };
      child.stdout.on("data", onData);
      child.stderr.on("data", onData);
      // Kill the whole process group so pipelines and children die too.
      const kill = () => {
        try {
          process.kill(-child.pid!, "SIGKILL");
        } catch {}
      };
      const timer = setTimeout(() => {
        out += `\n[timed out after ${i.timeout_ms ?? 120_000}ms]`;
        kill();
      }, i.timeout_ms ?? 120_000);
      ctx.signal.addEventListener("abort", kill, { once: true });
      child.on("close", (code) => {
        clearTimeout(timer);
        ctx.signal.removeEventListener("abort", kill);
        resolve(truncate(out.trimEnd() || "(no output)") + (code ? `\n[exit code ${code}]` : ""));
      });
      child.on("error", (e) => {
        clearTimeout(timer);
        resolve(`Failed to start: ${e.message}`);
      });
    });
  },
});

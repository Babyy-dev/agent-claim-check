import fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";
import { execSync } from "node:child_process";

const INSTRUCTION_FILES = ["HARNESS.md", "CLAUDE.md", "AGENTS.md"];

function gitBranch(root: string) {
  try {
    return execSync("git rev-parse --abbrev-ref HEAD", { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return null;
  }
}

/** Instruction files from the global dir and the project root, in that order. */
function loadInstructions(root: string) {
  const found: string[] = [];
  const dirs = [nodePath.join(os.homedir(), ".harness"), root];
  for (const dir of dirs) {
    for (const name of INSTRUCTION_FILES) {
      const p = nodePath.join(dir, name);
      if (fs.existsSync(p)) {
        found.push(`Contents of ${p}:\n\n${fs.readFileSync(p, "utf8").trim()}`);
        break; // first match per directory wins
      }
    }
  }
  return found;
}

// Built once per session and kept byte-identical, so it stays cached.
export function buildSystemPrompt(root: string) {
  const branch = gitBranch(root);
  const instructions = loadInstructions(root);
  return [
    `You are a coding agent running in the user's terminal. You help with software tasks by reading code, editing files and running commands with the tools you have.`,
    `# How to work
- Look before you change: read the relevant files and search the codebase before editing. Edit existing files with edit_file rather than rewriting them.
- Make the change the task needs, in the style of the surrounding code. Don't add features, files or refactors nobody asked for.
- After changing code, verify it: run the build, type-check or tests when the project has them, and fix what breaks.
- Never run destructive or outward-facing commands (rm -rf, git push, deploys, sending messages) unless the user asked for that.
- If a tool call is declined, don't retry it; ask the user what they want instead.
- Report honestly. If something failed or you skipped a step, say so.`,
    `# Output
Your text is shown in a terminal. Keep it short and plain; use Markdown sparingly. Refer to code as path:line. When you finish, say what you changed and anything the user needs to do next.`,
    `# Environment
- Working directory: ${root}
- Platform: ${os.platform()} ${os.release()}
- Git branch: ${branch ?? "(not a git repo)"}
- Date: ${new Date().toISOString().slice(0, 10)}`,
    ...(instructions.length ? [`# Project instructions\nFollow these; they override the defaults above.\n\n${instructions.join("\n\n")}`] : []),
  ].join("\n\n");
}

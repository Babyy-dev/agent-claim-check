import type { z } from "zod";
import nodePath from "node:path";

export type Risk = "read" | "write" | "exec";

export interface ToolContext {
  root: string; // project root; writes are confined here
  cwd: string;
  signal: AbortSignal;
  /** Files read this session; write/edit refuse to clobber unread files. */
  readFiles: Set<string>;
}

export interface Tool<S extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  schema: S;
  jsonSchema: Record<string, unknown>;
  risk: Risk;
  /** One-line summary shown in the transcript and permission prompt. */
  summary(input: z.infer<S>): string;
  /** Extra permission check, e.g. reads outside the project need asking. */
  needsApproval?(input: z.infer<S>, ctx: ToolContext): boolean;
  run(input: z.infer<S>, ctx: ToolContext): Promise<string>;
}

export function defineTool<S extends z.ZodType>(t: Tool<S>): Tool {
  return t as unknown as Tool;
}

export function resolvePath(ctx: ToolContext, p: string) {
  return nodePath.resolve(ctx.cwd, p);
}

export function insideRoot(ctx: ToolContext, abs: string) {
  const rel = nodePath.relative(ctx.root, abs);
  return rel === "" || (!rel.startsWith("..") && !nodePath.isAbsolute(rel));
}

export function truncate(s: string, max = 30_000) {
  if (s.length <= max) return s;
  const half = Math.floor(max / 2);
  return `${s.slice(0, half)}\n\n... [${s.length - max} chars truncated] ...\n\n${s.slice(-half)}`;
}

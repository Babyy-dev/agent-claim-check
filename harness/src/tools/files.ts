import fs from "node:fs/promises";
import nodePath from "node:path";
import { z } from "zod";
import { defineTool, insideRoot, resolvePath } from "./types.js";

const MAX_LINES = 2000;

export const readFile = defineTool({
  name: "read_file",
  description:
    "Read a text file. Returns lines prefixed with line numbers. Use offset/limit for large files (default first 2000 lines).",
  schema: z.object({
    path: z.string(),
    offset: z.number().int().min(1).optional(),
    limit: z.number().int().min(1).optional(),
  }),
  jsonSchema: {
    type: "object",
    properties: {
      path: { type: "string", description: "File path, absolute or relative to the working directory" },
      offset: { type: "integer", description: "1-based line to start from" },
      limit: { type: "integer", description: "Number of lines to read" },
    },
    required: ["path"],
  },
  risk: "read",
  summary: (i) => i.path,
  needsApproval: (i, ctx) => !insideRoot(ctx, resolvePath(ctx, i.path)),
  async run(i, ctx) {
    const abs = resolvePath(ctx, i.path);
    const text = await fs.readFile(abs, "utf8");
    if (text.includes("\0")) throw new Error("File looks binary; not reading it.");
    ctx.readFiles.add(abs);
    const lines = text.split("\n");
    const start = (i.offset ?? 1) - 1;
    const end = Math.min(lines.length, start + (i.limit ?? MAX_LINES));
    const body = lines
      .slice(start, end)
      .map((l, n) => `${String(start + n + 1).padStart(6)}\t${l.length > 2000 ? l.slice(0, 2000) + "…" : l}`)
      .join("\n");
    const more = end < lines.length ? `\n[${lines.length - end} more lines; use offset=${end + 1}]` : "";
    return (body || "[empty file]") + more;
  },
});

async function exists(p: string) {
  return fs.stat(p).then(() => true, () => false);
}

export const writeFile = defineTool({
  name: "write_file",
  description:
    "Create or fully overwrite a file. Prefer edit_file for changes to existing files. You must read_file an existing file before overwriting it.",
  schema: z.object({ path: z.string(), content: z.string() }),
  jsonSchema: {
    type: "object",
    properties: {
      path: { type: "string" },
      content: { type: "string", description: "Full file contents" },
    },
    required: ["path", "content"],
  },
  risk: "write",
  summary: (i) => `${i.path} (${i.content.split("\n").length} lines)`,
  async run(i, ctx) {
    const abs = resolvePath(ctx, i.path);
    if (!insideRoot(ctx, abs)) throw new Error(`Refusing to write outside the project root (${ctx.root}).`);
    if ((await exists(abs)) && !ctx.readFiles.has(abs))
      throw new Error("File exists and has not been read this session. read_file it first.");
    await fs.mkdir(nodePath.dirname(abs), { recursive: true });
    await fs.writeFile(abs, i.content);
    ctx.readFiles.add(abs);
    return `Wrote ${i.path}`;
  },
});

export const editFile = defineTool({
  name: "edit_file",
  description:
    "Replace an exact string in a file. old_string must match exactly (including whitespace) and be unique unless replace_all is true. Read the file first.",
  schema: z.object({
    path: z.string(),
    old_string: z.string().min(1),
    new_string: z.string(),
    replace_all: z.boolean().optional(),
  }),
  jsonSchema: {
    type: "object",
    properties: {
      path: { type: "string" },
      old_string: { type: "string" },
      new_string: { type: "string" },
      replace_all: { type: "boolean" },
    },
    required: ["path", "old_string", "new_string"],
  },
  risk: "write",
  summary: (i) => i.path,
  async run(i, ctx) {
    const abs = resolvePath(ctx, i.path);
    if (!insideRoot(ctx, abs)) throw new Error(`Refusing to edit outside the project root (${ctx.root}).`);
    if (!ctx.readFiles.has(abs)) throw new Error("read_file this file before editing it.");
    const text = await fs.readFile(abs, "utf8");
    const count = text.split(i.old_string).length - 1;
    if (count === 0) throw new Error("old_string not found in file.");
    if (count > 1 && !i.replace_all)
      throw new Error(`old_string matches ${count} places; add more context or set replace_all.`);
    const next = i.replace_all ? text.split(i.old_string).join(i.new_string) : text.replace(i.old_string, () => i.new_string);
    await fs.writeFile(abs, next);
    return `Edited ${i.path} (${i.replace_all ? count : 1} replacement${count > 1 && i.replace_all ? "s" : ""})`;
  },
});

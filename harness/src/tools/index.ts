import { bash } from "./bash.js";
import { editFile, readFile, writeFile } from "./files.js";
import { glob, grep } from "./search.js";
import type { Tool } from "./types.js";

export const TOOLS: Tool[] = [readFile, writeFile, editFile, bash, glob, grep];
export const toolByName = new Map(TOOLS.map((t) => [t.name, t]));

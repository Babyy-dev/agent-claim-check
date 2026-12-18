import fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";
import { randomUUID } from "node:crypto";

export const SESSION_DIR = nodePath.join(os.homedir(), ".harness", "sessions");

export interface SessionFile {
  id: string;
  provider: string;
  model: string;
  root: string;
  updatedAt: string;
  title: string;
  history: unknown[];
}

export function newSessionId() {
  return `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}-${randomUUID().slice(0, 6)}`;
}

export function saveSession(s: SessionFile) {
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  const p = nodePath.join(SESSION_DIR, `${s.id}.json`);
  // Write-then-rename so a crash mid-write can't corrupt the session.
  fs.writeFileSync(p + ".tmp", JSON.stringify(s));
  fs.renameSync(p + ".tmp", p);
}

export function listSessions(): SessionFile[] {
  if (!fs.existsSync(SESSION_DIR)) return [];
  return fs
    .readdirSync(SESSION_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(fs.readFileSync(nodePath.join(SESSION_DIR, f), "utf8")) as SessionFile)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function loadSession(idOrLast: string, root: string): SessionFile | null {
  const all = listSessions();
  if (idOrLast === "last") return all.find((s) => s.root === root) ?? null;
  return all.find((s) => s.id === idOrLast || s.id.startsWith(idOrLast)) ?? null;
}

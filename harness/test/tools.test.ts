import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { toolByName } from "../src/tools/index.js";
import { globToRegExp } from "../src/tools/search.js";
import { isReadOnlyCommand } from "../src/tools/bash.js";
import type { ToolContext } from "../src/tools/types.js";

function ctx(): ToolContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "harness-"));
  return { root, cwd: root, signal: new AbortController().signal, readFiles: new Set() };
}
const run = (name: string, input: unknown, c: ToolContext) => toolByName.get(name)!.run(input, c);

test("write, read, edit round trip", async () => {
  const c = ctx();
  await run("write_file", { path: "a/b.txt", content: "one\ntwo\nthree" }, c);
  assert.match(await run("read_file", { path: "a/b.txt" }, c), /2\ttwo/);
  await run("edit_file", { path: "a/b.txt", old_string: "two", new_string: "2" }, c);
  assert.equal(fs.readFileSync(path.join(c.root, "a/b.txt"), "utf8"), "one\n2\nthree");
});

test("edit refuses unread files and ambiguous matches", async () => {
  const c = ctx();
  fs.writeFileSync(path.join(c.root, "x.txt"), "aa aa");
  await assert.rejects(run("edit_file", { path: "x.txt", old_string: "aa", new_string: "b" }, c), /read_file/);
  await run("read_file", { path: "x.txt" }, c);
  await assert.rejects(run("edit_file", { path: "x.txt", old_string: "aa", new_string: "b" }, c), /2 places/);
  await run("edit_file", { path: "x.txt", old_string: "aa", new_string: "$&b", replace_all: true }, c);
  assert.equal(fs.readFileSync(path.join(c.root, "x.txt"), "utf8"), "$&b $&b");
});

test("writes outside the root are refused", async () => {
  const c = ctx();
  await assert.rejects(run("write_file", { path: "../escape.txt", content: "x" }, c), /outside/);
});

test("glob and grep", async () => {
  const c = ctx();
  fs.mkdirSync(path.join(c.root, "src/deep"), { recursive: true });
  fs.mkdirSync(path.join(c.root, "node_modules/pkg"), { recursive: true });
  fs.writeFileSync(path.join(c.root, "src/deep/a.ts"), "const needle = 1;\n");
  fs.writeFileSync(path.join(c.root, "src/b.js"), "needle\n");
  fs.writeFileSync(path.join(c.root, "node_modules/pkg/c.ts"), "needle\n");
  assert.equal(await run("glob", { pattern: "**/*.ts" }, c), "src/deep/a.ts");
  assert.equal(await run("glob", { pattern: "*.{ts,js}" }, c), "src/b.js\nsrc/deep/a.ts");
  assert.equal(await run("grep", { pattern: "needle", glob: "*.ts" }, c), "src/deep/a.ts:1:const needle = 1;");
});

test("globToRegExp", () => {
  assert.ok(globToRegExp("src/**/*.ts").test("src/x.ts"));
  assert.ok(globToRegExp("src/**/*.ts").test("src/a/b/x.ts"));
  assert.ok(!globToRegExp("src/*.ts").test("src/a/x.ts"));
});

test("bash runs, reports exit codes, and times out", async () => {
  const c = ctx();
  assert.equal(await run("bash", { command: "echo hi" }, c), "hi");
  assert.match(await run("bash", { command: "exit 3" }, c), /exit code 3/);
  assert.match(await run("bash", { command: "sleep 5", timeout_ms: 200 }, c), /timed out/);
});

test("read-only command detection", () => {
  assert.ok(isReadOnlyCommand("git status"));
  assert.ok(isReadOnlyCommand("ls -la src"));
  assert.ok(!isReadOnlyCommand("ls; rm -rf x"));
  assert.ok(!isReadOnlyCommand("cat a > b"));
  assert.ok(!isReadOnlyCommand("echo $(whoami)"));
  assert.ok(!isReadOnlyCommand("npm install"));
});

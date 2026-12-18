import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Agent, type Answer, type UI } from "../src/agent.js";
import type { Provider, StepResult, ToolOutcome } from "../src/providers/types.js";

// Scripted provider: returns the queued steps in order and records tool results.
class FakeProvider implements Provider {
  name = "fake"; model = "fake";
  usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  results: ToolOutcome[][] = [];
  users: string[] = [];
  constructor(private steps: StepResult[]) {}
  addUserMessage(t: string) { this.users.push(t); }
  async step(): Promise<StepResult> { return this.steps.shift() ?? { kind: "done" }; }
  addToolResults(r: ToolOutcome[]) { this.results.push(r); }
  exportHistory() { return []; } importHistory() {} clear() {}
}

function ui(answer: Answer, asked: string[] = []): UI {
  return { text() {}, thinking() {}, toolStart() {}, toolEnd() {}, notice() {},
    async ask(q) { asked.push(q); return answer; } };
}

test("loop runs tools and feeds results back until done", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "harness-"));
  const p = new FakeProvider([
    { kind: "tools", calls: [
      { id: "1", name: "write_file", input: { path: "hello.txt", content: "hi" } },
      { id: "2", name: "nope", input: {} },
      { id: "3", name: "read_file", input: { wrong: true } },
    ] },
    { kind: "tools", calls: [{ id: "4", name: "bash", input: { command: "cat hello.txt" } }] },
    { kind: "done" },
  ]);
  const asked: string[] = [];
  await new Agent(p, ui("yes", asked), "sys", root, "ask").run("go", new AbortController().signal);
  assert.equal(fs.readFileSync(path.join(root, "hello.txt"), "utf8"), "hi");
  const [first, second] = p.results;
  assert.deepEqual(first!.map((r) => r.isError), [false, true, true]);
  assert.match(first![1]!.content, /Unknown tool/);
  assert.match(first![2]!.content, /Invalid input/);
  assert.equal(second![0]!.content, "hi");
  assert.equal(asked.length, 1, "only the write asks; cat is read-only");
});

test("declined calls return an error result and nothing runs", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "harness-"));
  const p = new FakeProvider([
    { kind: "tools", calls: [{ id: "1", name: "bash", input: { command: "touch made.txt" } }] },
  ]);
  await new Agent(p, ui("no"), "sys", root, "ask").run("go", new AbortController().signal);
  assert.ok(!fs.existsSync(path.join(root, "made.txt")));
  assert.match(p.results[0]![0]!.content, /declined/);
});

test("invalid JSON from the model becomes an INVALID_JSON error", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "harness-"));
  const p = new FakeProvider([
    { kind: "tools", calls: [{ id: "1", name: "bash", input: null, rawInvalid: "{oops" }] },
  ]);
  await new Agent(p, ui("yes"), "sys", root, "yolo").run("go", new AbortController().signal);
  assert.match(p.results[0]![0]!.content, /INVALID_JSON/);
});

test("abort before tools marks them interrupted", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "harness-"));
  const ac = new AbortController(); ac.abort();
  const p = new FakeProvider([
    { kind: "tools", calls: [{ id: "1", name: "bash", input: { command: "touch x" } }] },
  ]);
  await new Agent(p, ui("yes"), "sys", root, "yolo").run("go", ac.signal);
  assert.match(p.results[0]![0]!.content, /Interrupted/);
  assert.ok(!fs.existsSync(path.join(root, "x")));
});

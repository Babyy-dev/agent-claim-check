import type { Provider, ToolCall, ToolOutcome } from "./providers/types.js";
import { TOOLS, toolByName } from "./tools/index.js";
import type { Tool, ToolContext } from "./tools/types.js";

export type PermissionMode = "ask" | "auto-edit" | "yolo";
export type Answer = "yes" | "no" | "always";

export interface UI {
  text(delta: string): void;
  thinking(delta: string): void;
  toolStart(name: string, summary: string): void;
  toolEnd(output: string, isError: boolean): void;
  notice(msg: string): void;
  ask(question: string): Promise<Answer>;
}

const MAX_STEPS = 100;

export class Agent {
  private alwaysAllow = new Set<string>();
  private readFiles = new Set<string>();

  constructor(
    public provider: Provider,
    private ui: UI,
    private system: string,
    private root: string,
    public mode: PermissionMode,
  ) {}

  /** Runs one user request to completion: model -> tools -> model ... */
  async run(userText: string, signal: AbortSignal, onStep?: () => void) {
    this.provider.addUserMessage(userText);
    const specs = TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.jsonSchema }));

    for (let step = 0; step < MAX_STEPS; step++) {
      const res = await this.provider.step({
        system: this.system,
        tools: specs,
        signal,
        onText: (d) => this.ui.text(d),
        onThinking: (d) => this.ui.thinking(d),
      });
      onStep?.();
      if (res.kind === "done") return;
      if (res.kind === "stopped") {
        this.ui.notice(`stopped: ${res.reason}`);
        return;
      }

      const results: ToolOutcome[] = [];
      for (const call of res.calls) {
        if (signal.aborted) {
          results.push({ id: call.id, content: "Interrupted by the user before this ran.", isError: true });
          continue;
        }
        results.push(await this.execute(call, signal));
      }
      this.provider.addToolResults(results);
      onStep?.();
      if (signal.aborted) return;
    }
    this.ui.notice(`stopped after ${MAX_STEPS} steps`);
  }

  private async execute(call: ToolCall, signal: AbortSignal): Promise<ToolOutcome> {
    const fail = (content: string): ToolOutcome => {
      this.ui.toolEnd(content, true);
      return { id: call.id, content, isError: true };
    };
    const tool = toolByName.get(call.name);
    if (!tool) {
      this.ui.toolStart(call.name, "");
      return fail(`Unknown tool "${call.name}". Available: ${TOOLS.map((t) => t.name).join(", ")}`);
    }
    if (call.rawInvalid !== undefined) {
      this.ui.toolStart(call.name, "(invalid arguments)");
      return fail(JSON.stringify({ INVALID_JSON: call.rawInvalid }));
    }
    // Validate before running: streamed tool inputs are not validated server-side.
    const parsed = tool.schema.safeParse(call.input);
    if (!parsed.success) {
      this.ui.toolStart(call.name, "(invalid arguments)");
      return fail(`Invalid input: ${parsed.error.message}`);
    }
    const input = parsed.data;
    const summary = tool.summary(input);
    this.ui.toolStart(tool.name, summary);

    const ctx: ToolContext = { root: this.root, cwd: this.root, signal, readFiles: this.readFiles };
    if (!(await this.permitted(tool, input, ctx, summary))) {
      return fail("The user declined this tool call. Ask them how they'd like to proceed instead of retrying.");
    }
    try {
      const out = await tool.run(input, ctx);
      this.ui.toolEnd(out, false);
      return { id: call.id, content: out, isError: false };
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e));
    }
  }

  private async permitted(tool: Tool, input: unknown, ctx: ToolContext, summary: string) {
    if (this.mode === "yolo" || this.alwaysAllow.has(tool.name)) return true;
    const flagged = tool.needsApproval?.(input, ctx) ?? false;
    if (tool.risk === "read" && !flagged) return true;
    if (tool.risk === "write" && this.mode === "auto-edit") return true;
    if (tool.risk === "exec" && !flagged) return true;
    const ans = await this.ui.ask(`Allow ${tool.name}: ${summary}?`);
    if (ans === "always") this.alwaysAllow.add(tool.name);
    return ans !== "no";
  }
}

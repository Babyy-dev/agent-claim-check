import Anthropic from "@anthropic-ai/sdk";
import type { Provider, StepOptions, StepResult, ToolOutcome, Usage } from "./types.js";

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

// Claude via the Messages API. History is append-only: assistant turns go back
// exactly as received (thinking blocks included), which preserved thinking and
// prompt caching both rely on.
export class AnthropicProvider implements Provider {
  readonly name = "anthropic";
  readonly usage: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  private client = new Anthropic();
  private messages: Anthropic.Beta.BetaMessageParam[] = [];

  constructor(
    readonly model: string,
    private effort: Effort,
  ) {}

  addUserMessage(text: string) {
    this.messages.push({ role: "user", content: text });
  }

  addToolResults(results: ToolOutcome[]) {
    // All results for one assistant turn go in a single user message.
    this.messages.push({
      role: "user",
      content: results.map((r) => ({
        type: "tool_result" as const,
        tool_use_id: r.id,
        content: r.content,
        is_error: r.isError,
      })),
    });
  }

  async step(opts: StepOptions): Promise<StepResult> {
    let jsonRetries = 0;
    for (;;) {
      const stream = this.client.beta.messages.stream(
        {
          model: this.model,
          max_tokens: 64000,
          // Stable prefix first: tools -> system -> messages, cached.
          system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
          tools: opts.tools.map((t) => ({
            name: t.name,
            description: t.description,
            input_schema: t.inputSchema as Anthropic.Beta.BetaTool.InputSchema,
            eager_input_streaming: true,
          })),
          messages: this.messages,
          cache_control: { type: "ephemeral" },
          thinking: { type: "adaptive", display: "summarized" },
          output_config: { effort: this.effort },
          // If a safety classifier declines, the server retries on a fallback model.
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
        },
        { signal: opts.signal },
      );
      stream.on("text", (d) => opts.onText(d));
      stream.on("thinking", (d) => opts.onThinking(d));

      let msg: Anthropic.Beta.BetaMessage;
      try {
        msg = await stream.finalMessage();
      } catch (err) {
        // API errors (auth, rate limit, abort) go up. A tool input the SDK could
        // not parse, or a dropped connection, is retried a couple of times.
        if (err instanceof Anthropic.APIError || opts.signal.aborted || jsonRetries++ >= 2) throw err;
        opts.onText("\n[stream error, retrying turn]\n");
        continue;
      }

      this.usage.inputTokens += msg.usage.input_tokens;
      this.usage.outputTokens += msg.usage.output_tokens;
      this.usage.cacheReadTokens += msg.usage.cache_read_input_tokens ?? 0;
      this.usage.cacheWriteTokens += msg.usage.cache_creation_input_tokens ?? 0;

      if (msg.stop_reason === "refusal") {
        const why = msg.stop_details?.category ?? "unspecified";
        return { kind: "stopped", reason: `model declined (${why})` };
      }

      this.messages.push({ role: "assistant", content: msg.content as Anthropic.Beta.BetaContentBlockParam[] });

      if (msg.stop_reason === "pause_turn") continue;

      const calls = msg.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      if (calls.length === 0) {
        if (msg.stop_reason === "max_tokens") return { kind: "stopped", reason: "hit max_tokens" };
        return { kind: "done" };
      }
      if (msg.stop_reason === "max_tokens") {
        // A truncated tool input often still parses; never run it.
        this.addToolResults(
          calls.map((c) => ({ id: c.id, content: "Output was cut off at max_tokens; tool not run.", isError: true })),
        );
        return { kind: "stopped", reason: "tool input truncated at max_tokens" };
      }
      return { kind: "tools", calls: calls.map((c) => ({ id: c.id, name: c.name, input: c.input })) };
    }
  }

  exportHistory() {
    return this.messages;
  }
  importHistory(h: unknown[]) {
    this.messages = h as Anthropic.Beta.BetaMessageParam[];
  }
  clear() {
    this.messages = [];
  }
}

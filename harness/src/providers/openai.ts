import OpenAI from "openai";
import type { Provider, StepOptions, StepResult, ToolCall, ToolOutcome, Usage } from "./types.js";

// Any OpenAI-compatible Chat Completions endpoint: Groq, OpenAI, OpenRouter,
// Ollama, LM Studio, vLLM...
export class OpenAICompatProvider implements Provider {
  readonly usage: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  private client: OpenAI;
  private messages: OpenAI.ChatCompletionMessageParam[] = [];

  constructor(
    readonly name: string,
    readonly model: string,
    opts: { apiKey?: string; baseURL?: string },
  ) {
    this.client = new OpenAI({ apiKey: opts.apiKey, baseURL: opts.baseURL });
  }

  addUserMessage(text: string) {
    this.messages.push({ role: "user", content: text });
  }

  addToolResults(results: ToolOutcome[]) {
    for (const r of results) {
      this.messages.push({
        role: "tool",
        tool_call_id: r.id,
        content: r.isError ? `ERROR: ${r.content}` : r.content,
      });
    }
  }

  async step(opts: StepOptions): Promise<StepResult> {
    const stream = this.client.chat.completions.stream(
      {
        model: this.model,
        messages: [{ role: "system", content: opts.system }, ...this.messages],
        tools: opts.tools.map((t) => ({
          type: "function" as const,
          function: { name: t.name, description: t.description, parameters: t.inputSchema },
        })),
        stream_options: { include_usage: true },
      },
      { signal: opts.signal },
    );
    stream.on("content.delta", ({ delta }) => opts.onText(delta));

    const completion = await stream.finalChatCompletion();
    if (completion.usage) {
      this.usage.inputTokens += completion.usage.prompt_tokens;
      this.usage.outputTokens += completion.usage.completion_tokens;
    }
    const choice = completion.choices[0];
    if (!choice) return { kind: "stopped", reason: "empty response" };
    const msg = choice.message;
    const toolCalls = (msg.tool_calls ?? []).filter((c) => c.type === "function");

    this.messages.push({
      role: "assistant",
      content: msg.content ?? "",
      ...(toolCalls.length ? { tool_calls: toolCalls.map((c) => ({ id: c.id, type: "function" as const, function: { name: c.function.name, arguments: c.function.arguments } })) } : {}),
    });

    if (toolCalls.length === 0) {
      return choice.finish_reason === "length" ? { kind: "stopped", reason: "hit max tokens" } : { kind: "done" };
    }
    if (choice.finish_reason === "length") {
      this.addToolResults(toolCalls.map((c) => ({ id: c.id, content: "Output was cut off; tool not run.", isError: true })));
      return { kind: "stopped", reason: "tool input truncated" };
    }

    const calls: ToolCall[] = toolCalls.map((c) => {
      try {
        return { id: c.id, name: c.function.name, input: JSON.parse(c.function.arguments || "{}") };
      } catch {
        return { id: c.id, name: c.function.name, input: null, rawInvalid: c.function.arguments };
      }
    });
    return { kind: "tools", calls };
  }

  exportHistory() {
    return this.messages;
  }
  importHistory(h: unknown[]) {
    this.messages = h as OpenAI.ChatCompletionMessageParam[];
  }
  clear() {
    this.messages = [];
  }
}

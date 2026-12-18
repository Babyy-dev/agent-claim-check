// The contract every model backend implements. Each provider keeps the
// conversation in its own native format, so nothing provider-specific
// (thinking blocks, tool-call ids, cache markers) is lost in translation.

export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>; // JSON Schema (type: "object")
}

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
  /** Set when the model's arguments could not be parsed at all. */
  rawInvalid?: string;
}

export interface ToolOutcome {
  id: string;
  content: string;
  isError: boolean;
}

export type StepResult =
  | { kind: "done" }
  | { kind: "tools"; calls: ToolCall[] }
  | { kind: "stopped"; reason: string };

export interface StepOptions {
  system: string;
  tools: ToolSpec[];
  signal: AbortSignal;
  onText: (delta: string) => void;
  onThinking: (delta: string) => void;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface Provider {
  readonly name: string;
  readonly model: string;
  readonly usage: Usage;
  addUserMessage(text: string): void;
  /** One model call: streams output, appends the assistant turn to history. */
  step(opts: StepOptions): Promise<StepResult>;
  addToolResults(results: ToolOutcome[]): void;
  exportHistory(): unknown[];
  importHistory(history: unknown[]): void;
  clear(): void;
}

export interface LlmToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: string;
  thoughtSignature?: string;
}

export type LlmChatMessage =
  | {
      role: "system" | "user";
      content: string;
    }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: LlmToolCall[];
    }
  | {
      role: "tool";
      tool_call_id: string;
      name: string;
      content: string;
    };

export interface LlmUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface LlmCompletionResult {
  content: string;
  toolCalls: LlmToolCall[];
  usage: LlmUsage;
  finishReason: string;
  model: string;
  provider: string;
}

export interface LlmConfig {
  provider: "openai" | "gemini";
  model: string;
  apiKey: string;
  timeoutMs: number;
  maxRetries: number;
}

export function getLlmConfig(): LlmConfig {
  const providerRaw = (process.env.LLM_PROVIDER || "openai").toLowerCase();
  const provider: "openai" | "gemini" =
    providerRaw === "gemini" ? "gemini" : "openai";

  const model =
    process.env.LLM_MODEL ||
    (provider === "gemini" ? "gemini-2.5-flash" : "gpt-4o-mini");

  const apiKey =
    process.env.LLM_API_KEY ||
    (provider === "gemini"
      ? process.env.GEMINI_API_KEY || ""
      : process.env.OPENAI_API_KEY || "");

  if (!apiKey) {
    throw new Error(
      `Missing LLM API key for provider "${provider}". Set LLM_API_KEY or ${
        provider === "gemini" ? "GEMINI_API_KEY" : "OPENAI_API_KEY"
      }.`
    );
  }

  return {
    provider,
    model,
    apiKey,
    timeoutMs: Number(process.env.LLM_TIMEOUT_MS || 45000),
    maxRetries: Number(process.env.LLM_MAX_RETRIES || 5),
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryDelayMs(bodyText: string): number {
  const matchSec = bodyText.match(/retry in\s+([\d.]+)s/i);
  if (matchSec) {
    return Math.ceil(Number(matchSec[1]) * 1000) + 500;
  }
  const matchJson = bodyText.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (matchJson) {
    return Number(matchJson[1]) * 1000 + 500;
  }
  return 0;
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  maxRetries: number
): Promise<Response> {
  let attempt = 0;
  while (true) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);

      if (
        (res.status === 429 || res.status >= 500) &&
        attempt < maxRetries
      ) {
        let bodyDelayMs = 0;
        if (res.status === 429) {
          const cloneText = await res.clone().text().catch(() => "");
          if (
            cloneText.includes("insufficient_quota") ||
            cloneText.includes("credit_balance_exhausted")
          ) {
            return res;
          }
          bodyDelayMs = parseRetryDelayMs(cloneText);
        }
        const retryAfterHeader = res.headers.get("retry-after");
        const retryAfterMs = retryAfterHeader
          ? Number(retryAfterHeader) * 1000
          : 0;
        const backoffMs = Math.min(
          65000,
          Math.max(
            bodyDelayMs,
            retryAfterMs,
            1500 * Math.pow(2, attempt) + Math.floor(Math.random() * 500)
          )
        );
        attempt++;
        await sleep(backoffMs);
        continue;
      }

      return res;
    } catch (err) {
      clearTimeout(timer);
      if (attempt < maxRetries) {
        const backoffMs =
          800 * Math.pow(2, attempt) + Math.floor(Math.random() * 400);
        attempt++;
        await sleep(backoffMs);
        continue;
      }
      throw err;
    }
  }
}

async function callOpenAi(
  config: LlmConfig,
  messages: LlmChatMessage[],
  tools: LlmToolDefinition[],
  onTextDelta?: (delta: string) => void
): Promise<LlmCompletionResult> {
  const openAiMessages = messages.map((m) => {
    if (m.role === "assistant" && m.tool_calls && m.tool_calls.length > 0) {
      return {
        role: "assistant",
        content: m.content ?? "",
        tool_calls: m.tool_calls.map((tc) => ({
          id: tc.id,
          type: "function",
          function: {
            name: tc.name,
            arguments: tc.arguments,
          },
        })),
      };
    }
    if (m.role === "tool") {
      return {
        role: "tool",
        tool_call_id: m.tool_call_id,
        content: m.content,
      };
    }
    return {
      role: m.role,
      content: m.content,
    };
  });

  const body: Record<string, unknown> = {
    model: config.model,
    messages: openAiMessages,
    temperature: 0.2,
    stream: Boolean(onTextDelta),
  };
  if (onTextDelta) {
    body.stream_options = { include_usage: true };
  }
  if (tools.length > 0) {
    body.tools = tools.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));
    body.tool_choice = "auto";
  }

  const baseUrl =
    process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
  const res = await fetchWithRetry(
    `${baseUrl}/chat/completions`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(body),
    },
    config.timeoutMs,
    config.maxRetries
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `OpenAI API error (${res.status}): ${errText.slice(0, 300)}`
    );
  }

  if (!onTextDelta) {
    const data = (await res.json()) as {
      model?: string;
      choices?: Array<{
        finish_reason?: string;
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            id: string;
            function: { name: string; arguments: string };
          }>;
        };
      }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
    };

    const choice = data.choices?.[0];
    return {
      content: choice?.message?.content ?? "",
      toolCalls:
        choice?.message?.tool_calls?.map((tc) => ({
          id: tc.id,
          name: tc.function.name,
          arguments: tc.function.arguments,
        })) ?? [],
      usage: {
        promptTokens: data.usage?.prompt_tokens ?? 0,
        completionTokens: data.usage?.completion_tokens ?? 0,
        totalTokens: data.usage?.total_tokens ?? 0,
      },
      finishReason: choice?.finish_reason ?? "stop",
      model: data.model ?? config.model,
      provider: config.provider,
    };
  }

  // Streaming SSE parser for OpenAI chat completions
  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error("OpenAI streaming response had no body.");
  }

  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let finishReason = "stop";
  let modelUsed = config.model;
  let usage: LlmUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  const toolCallsByIndex = new Map<
    number,
    { id: string; name: string; arguments: string }
  >();

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const payloadStr = line.slice(5).trim();
      if (payloadStr === "[DONE]") continue;

      let chunk: {
        model?: string;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          total_tokens?: number;
        };
        choices?: Array<{
          finish_reason?: string | null;
          delta?: {
            content?: string | null;
            tool_calls?: Array<{
              index: number;
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
          };
        }>;
      };
      try {
        chunk = JSON.parse(payloadStr);
      } catch {
        continue;
      }

      if (chunk.model) modelUsed = chunk.model;
      if (chunk.usage) {
        usage = {
          promptTokens: chunk.usage.prompt_tokens ?? 0,
          completionTokens: chunk.usage.completion_tokens ?? 0,
          totalTokens: chunk.usage.total_tokens ?? 0,
        };
      }

      const choice = chunk.choices?.[0];
      if (!choice) continue;
      if (choice.finish_reason) finishReason = choice.finish_reason;

      const delta = choice.delta;
      if (delta?.content) {
        content += delta.content;
        onTextDelta(delta.content);
      }
      if (delta?.tool_calls) {
        for (const tc of delta.tool_calls) {
          const existing = toolCallsByIndex.get(tc.index) ?? {
            id: tc.id || `call_${tc.index}`,
            name: "",
            arguments: "",
          };
          if (tc.id) existing.id = tc.id;
          if (tc.function?.name) existing.name += tc.function.name;
          if (tc.function?.arguments) existing.arguments += tc.function.arguments;
          toolCallsByIndex.set(tc.index, existing);
        }
      }
    }
  }

  return {
    content,
    toolCalls: [...toolCallsByIndex.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v),
    usage,
    finishReason,
    model: modelUsed,
    provider: config.provider,
  };
}

function sanitizeGeminiSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const allowedKeys = new Set([
    "type",
    "description",
    "enum",
    "items",
    "properties",
    "required",
    "minimum",
    "maximum",
    "nullable",
  ]);
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema)) {
    if (!allowedKeys.has(k)) continue;
    if (k === "properties" && v && typeof v === "object" && !Array.isArray(v)) {
      const propsObj: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) {
        if (pv && typeof pv === "object" && !Array.isArray(pv)) {
          propsObj[pk] = sanitizeGeminiSchema(pv as Record<string, unknown>);
        }
      }
      if (Object.keys(propsObj).length > 0) {
        copy.properties = propsObj;
      }
      continue;
    }
    if (k === "items" && v && typeof v === "object" && !Array.isArray(v)) {
      copy.items = sanitizeGeminiSchema(v as Record<string, unknown>);
      continue;
    }
    copy[k] = v;
  }
  if (typeof schema.exclusiveMinimum === "number" && copy.minimum === undefined) {
    copy.minimum = copy.type === "integer" ? schema.exclusiveMinimum + 1 : schema.exclusiveMinimum;
  }
  return copy;
}

async function callGemini(
  config: LlmConfig,
  messages: LlmChatMessage[],
  tools: LlmToolDefinition[],
  onTextDelta?: (delta: string) => void
): Promise<LlmCompletionResult> {
  const systemText = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");

  const contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> =
    [];

  for (const m of messages) {
    if (m.role === "system") continue;
    if (m.role === "user") {
      contents.push({ role: "user", parts: [{ text: m.content }] });
    } else if (m.role === "assistant") {
      const parts: Array<Record<string, unknown>> = [];
      if (m.content) parts.push({ text: m.content });
      if (m.tool_calls) {
        for (const tc of m.tool_calls) {
          const fcPart: Record<string, unknown> = {
            functionCall: {
              name: tc.name,
              args: JSON.parse(tc.arguments || "{}"),
            },
          };
          if (tc.thoughtSignature) {
            fcPart.thoughtSignature = tc.thoughtSignature;
          }
          parts.push(fcPart);
        }
      }
      contents.push({ role: "model", parts });
    } else if (m.role === "tool") {
      contents.push({
        role: "user",
        parts: [
          {
            functionResponse: {
              name: m.name,
              response: { result: m.content },
            },
          },
        ],
      });
    }
  }

  const body: Record<string, unknown> = {
    contents,
    generationConfig: {
      temperature: 0.2,
      ...(config.model.includes("2.5")
        ? { thinkingConfig: { thinkingBudget: 0 } }
        : {}),
    },
  };
  if (systemText) {
    body.systemInstruction = { parts: [{ text: systemText }] };
  }
  if (tools.length > 0) {
    body.tools = [
      {
        functionDeclarations: tools.map((t) => {
          const params = sanitizeGeminiSchema(t.parameters);
          const decl: Record<string, unknown> = {
            name: t.name,
            description: t.description,
          };
          if (params.properties && Object.keys(params.properties as object).length > 0) {
            decl.parameters = params;
          }
          return decl;
        }),
      },
    ];
  }

  const endpoint = onTextDelta ? "streamGenerateContent?alt=sse&" : "generateContent?";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.model
  )}:${endpoint}key=${encodeURIComponent(config.apiKey)}`;

  const res = await fetchWithRetry(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    config.timeoutMs,
    config.maxRetries
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Gemini API error (${res.status}): ${errText.slice(0, 300)}`
    );
  }

  type GeminiChunk = {
    candidates?: Array<{
      finishReason?: string;
      content?: {
        parts?: Array<{
          text?: string;
          thoughtSignature?: string;
          functionCall?: { name: string; args?: Record<string, unknown> };
        }>;
      };
    }>;
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      totalTokenCount?: number;
    };
  };

  if (!onTextDelta) {
    const data = (await res.json()) as GeminiChunk;
    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const text = parts
      .filter((p) => typeof p.text === "string")
      .map((p) => p.text)
      .join("");

    const toolCalls: LlmToolCall[] = parts
      .filter((p) => p.functionCall)
      .map((p, idx) => ({
        id: `gemini_call_${Date.now()}_${idx}`,
        name: p.functionCall!.name,
        arguments: JSON.stringify(p.functionCall!.args ?? {}),
        thoughtSignature: p.thoughtSignature,
      }));

    return {
      content: text,
      toolCalls,
      usage: {
        promptTokens: data.usageMetadata?.promptTokenCount ?? 0,
        completionTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
        totalTokens: data.usageMetadata?.totalTokenCount ?? 0,
      },
      finishReason: data.candidates?.[0]?.finishReason ?? "STOP",
      model: config.model,
      provider: config.provider,
    };
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error("Gemini streaming response had no body.");
  }

  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let finishReason = "STOP";
  let usage: LlmUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  const toolCalls: LlmToolCall[] = [];
  let toolCallSeq = 0;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const payloadStr = line.slice(5).trim();
      if (!payloadStr || payloadStr === "[DONE]") continue;

      let chunk: GeminiChunk;
      try {
        chunk = JSON.parse(payloadStr) as GeminiChunk;
      } catch {
        continue;
      }

      if (chunk.usageMetadata) {
        usage = {
          promptTokens: chunk.usageMetadata.promptTokenCount ?? usage.promptTokens,
          completionTokens:
            chunk.usageMetadata.candidatesTokenCount ?? usage.completionTokens,
          totalTokens: chunk.usageMetadata.totalTokenCount ?? usage.totalTokens,
        };
      }

      const candidate = chunk.candidates?.[0];
      if (!candidate) continue;
      if (candidate.finishReason) finishReason = candidate.finishReason;

      const parts = candidate.content?.parts ?? [];
      for (const p of parts) {
        if (typeof p.text === "string" && p.text.length > 0) {
          text += p.text;
          onTextDelta(p.text);
        }
        if (p.functionCall) {
          toolCalls.push({
            id: `gemini_call_${Date.now()}_${toolCallSeq++}`,
            name: p.functionCall.name,
            arguments: JSON.stringify(p.functionCall.args ?? {}),
            thoughtSignature: p.thoughtSignature,
          });
        }
      }
    }
  }

  return {
    content: text,
    toolCalls,
    usage,
    finishReason,
    model: config.model,
    provider: config.provider,
  };
}

export async function runLlmCompletion(params: {
  messages: LlmChatMessage[];
  tools: LlmToolDefinition[];
  onTextDelta?: (delta: string) => void;
  config?: LlmConfig;
}): Promise<LlmCompletionResult> {
  const config = params.config ?? getLlmConfig();
  if (config.provider === "gemini") {
    return callGemini(config, params.messages, params.tools, params.onTextDelta);
  }
  return callOpenAi(config, params.messages, params.tools, params.onTextDelta);
}

export async function transcribeAudioWithGemini(params: {
  audioBase64: string;
  mimeType: string;
  languageHint?: string;
}): Promise<{ transcript: string; detectedLanguage: string }> {
  const config = getLlmConfig();
  if (config.provider !== "gemini") {
    throw new Error("Voice audio transcription requires LLM_PROVIDER=gemini.");
  }

  const cleanMime = (params.mimeType || "audio/webm").split(";")[0].trim().toLowerCase();
  const safeMime =
    cleanMime === "audio/x-wav"
      ? "audio/wav"
      : cleanMime === "audio/mp3"
        ? "audio/mpeg"
        : cleanMime || "audio/webm";

  const hintNote =
    params.languageHint && params.languageHint !== "auto"
      ? `Expected language hint: ${params.languageHint} (user may code-switch).`
      : "Auto-detect any language spoken (English, Telugu, Tenglish, Hindi, Hinglish, Tamil, Kannada, Malayalam, Marathi, Bengali, Gujarati, Spanish, French, etc.).";

  const prompt = `Listen to this food-ordering voice command carefully. ${hintNote}
Return ONLY a valid JSON object with two string keys:
- "detectedLanguage": one of ["English","Tenglish","Hindi / Hinglish","Telugu","Tamil","Kannada","Malayalam","Marathi","Bengali","Gujarati","Spanish","French"]
- "transcript": exact words spoken by the user in their natural script/words (if pure speech, keep exact phrase so the food ordering assistant can act on it).`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.model
  )}:generateContent?key=${encodeURIComponent(config.apiKey)}`;

  const body = {
    contents: [
      {
        role: "user",
        parts: [
          { text: prompt },
          { inlineData: { mimeType: safeMime, data: params.audioBase64 } },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: "application/json",
      ...(config.model.includes("2.5")
        ? { thinkingConfig: { thinkingBudget: 0 } }
        : {}),
    },
  };

  const res = await fetchWithRetry(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    config.timeoutMs,
    2
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini voice error (${res.status}): ${errText.slice(0, 240)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawText = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? "")
    .join("")
    .trim();

  const cleanedJson = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
  const parsed = JSON.parse(cleanedJson) as {
    transcript?: string;
    detectedLanguage?: string;
  };
  return {
    transcript: String(parsed.transcript ?? "").trim(),
    detectedLanguage: String(parsed.detectedLanguage ?? "English").trim(),
  };
}

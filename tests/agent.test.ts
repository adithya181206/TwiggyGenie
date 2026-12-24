import { describe, expect, it } from "vitest";
import { getLlmConfig } from "../src/agent/llmAdapter.js";
import { ChatRequestSchema } from "../src/api/routes/agent.js";
import {
  detectTextScriptOrLanguage,
  resolveMessageLanguage,
} from "../src/domain/language.js";

describe("LLM Adapter configuration", () => {
  it("supports openai and gemini providers cleanly via environment variables", () => {
    const prevProvider = process.env.LLM_PROVIDER;
    const prevModel = process.env.LLM_MODEL;
    const prevKey = process.env.LLM_API_KEY;
    try {
      process.env.LLM_PROVIDER = "openai";
      process.env.LLM_MODEL = "gpt-4o-mini";
      process.env.LLM_API_KEY = "test-openai-key";
      const oa = getLlmConfig();
      expect(oa.provider).toBe("openai");
      expect(oa.model).toBe("gpt-4o-mini");
      expect(oa.apiKey).toBe("test-openai-key");

      process.env.LLM_PROVIDER = "gemini";
      process.env.LLM_MODEL = "gemini-2.5-flash";
      process.env.LLM_API_KEY = "test-gemini-key";
      const gm = getLlmConfig();
      expect(gm.provider).toBe("gemini");
      expect(gm.model).toBe("gemini-2.5-flash");
      expect(gm.apiKey).toBe("test-gemini-key");
    } finally {
      if (prevProvider === undefined) delete process.env.LLM_PROVIDER;
      else process.env.LLM_PROVIDER = prevProvider;
      if (prevModel === undefined) delete process.env.LLM_MODEL;
      else process.env.LLM_MODEL = prevModel;
      if (prevKey === undefined) delete process.env.LLM_API_KEY;
      else process.env.LLM_API_KEY = prevKey;
    }
  });

  it("detects Telugu, Tenglish, Hindi, Hinglish, Tamil, and English reliably", () => {
    expect(detectTextScriptOrLanguage("నాకు దగ్గరలో ఉన్న రెస్టారెంట్లు చూపించు").language).toBe("Telugu");
    expect(detectTextScriptOrLanguage("daggarlo restaurants chupinchu naku biryani kavali").language).toBe("Tenglish");
    expect(detectTextScriptOrLanguage("मुझे पास के रेस्तरां दिखाओ").language).toBe("Hindi / Hinglish");
    expect(detectTextScriptOrLanguage("mujhe paas ke restaurants dikhao jaldi").language).toBe("Hindi / Hinglish");
    expect(detectTextScriptOrLanguage("எனக்கு உணவு வேண்டும்").language).toBe("Tamil");
    expect(detectTextScriptOrLanguage("display nearby restaurants").language).toBe("English");

    const explicit = resolveMessageLanguage("display nearby restaurants", "Telugu", false);
    expect(explicit.language).toBe("Telugu");
    expect(explicit.speechLocale).toBe("te-IN");
  });

  it("handles long conversations (>30 history messages) without Zod validation errors", () => {
    const longHistory = Array.from({ length: 60 }, (_, idx) => ({
      role: idx % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `Turn ${idx} message `.repeat(500),
    }));
    const parsed = ChatRequestSchema.safeParse({
      message: "Show nearby restaurants",
      history: longHistory,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.history.length).toBeLessThanOrEqual(24);
      expect(parsed.data.history[0].content.length).toBeLessThanOrEqual(8000);
    }
  });
});

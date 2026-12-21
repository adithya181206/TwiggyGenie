import { describe, expect, it } from "vitest";
import { getLlmConfig } from "../src/agent/llmAdapter.js";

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
});

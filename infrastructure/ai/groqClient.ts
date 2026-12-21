/**
 * Groq AI Client Wrapper (Zero AWS, lightweight fetch-based OpenAI-compatible API)
 * Per Global Rule G9: No silent demo/mock fallbacks; missing/invalid config fails explicitly.
 */

export interface GroqCompletionOptions {
  systemPrompt: string;
  userPrompt: string;
  model?: string;
  temperature?: number;
  responseFormat?: "text" | "json_object";
  maxTokens?: number;
}

export interface GroqCompletionResult {
  content: string;
  success: boolean;
  model: string;
  error?: string;
}

export async function groqChatCompletion({
  systemPrompt,
  userPrompt,
  model = process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
  temperature = 0.2,
  responseFormat = "text",
  maxTokens = 1500,
}: GroqCompletionOptions): Promise<GroqCompletionResult> {
  const apiKey = process.env.GROQ_API_KEY;

  const isInvalidKey =
    !apiKey ||
    apiKey.includes("placeholder") ||
    apiKey.includes("mock") ||
    apiKey.includes("dummy") ||
    apiKey.includes("your_") ||
    !apiKey.startsWith("gsk_");

  if (isInvalidKey) {
    return {
      success: false,
      model,
      content: "",
      error: "GROQ_API_KEY is not configured or invalid.",
    };
  }

  try {
    const payload: Record<string, any> = {
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature,
      max_tokens: maxTokens,
    };

    if (responseFormat === "json_object") {
      payload.response_format = { type: "json_object" };
    }

    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const json = await res.json();
    if (!res.ok) {
      return {
        success: false,
        model,
        content: "",
        error: json.error?.message || `Groq API HTTP ${res.status}`,
      };
    }

    const content = json.choices?.[0]?.message?.content || "";
    return {
      success: true,
      model: json.model || model,
      content,
    };
  } catch (err: any) {
    return {
      success: false,
      model,
      content: "",
      error: err?.message || "Network error communicating with Groq API",
    };
  }
}

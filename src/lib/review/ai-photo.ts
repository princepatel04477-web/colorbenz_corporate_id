import type { CorrectionReason } from "./deterministic";

export class RetryableProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetryableProviderError";
  }
}

export interface PhotoAiResult {
  configured: boolean;
  passed: boolean;
  reasons: CorrectionReason[];
  normalizedPhotoBytes?: Uint8Array;
}

export async function runAiPhotoQualityCheck(
  photoBytes: Uint8Array,
  mimeType: string
): Promise<PhotoAiResult> {
  const provider = (process.env.PHOTO_AI_PROVIDER || "none").toLowerCase();
  const apiKey =
    process.env.PHOTO_AI_API_KEY ||
    (provider === "gemini" ? process.env.GEMINI_API_KEY || "" : "");

  // External photo processing is enabled ONLY after a provider is configured
  if (provider === "none" || !apiKey) {
    return { configured: false, passed: true, reasons: [] };
  }

  if (provider === "gemini") {
    const model = process.env.PHOTO_AI_MODEL || "gemini-2.5-flash";
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    let res: Response;
    try {
      const base64 = Buffer.from(photoBytes).toString("base64");
      res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: 'Inspect this corporate ID portrait for: blur, poor lighting, bad framing (face cut off or too small), or multiple faces. Respond strictly as JSON: {"passed": boolean, "issues": [{"code": string, "message": string}]}. Give actionable, polite instructions if failed.',
                },
                {
                  inlineData: {
                    mimeType,
                    data: base64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.1,
          },
        }),
        signal: AbortSignal.timeout(20000),
      });
    } catch (err) {
      throw new RetryableProviderError(
        `Gemini photo check network error: ${
          err instanceof Error ? err.message : "timeout"
        }`
      );
    }

    if (res.status >= 500 || res.status === 429) {
      throw new RetryableProviderError(
        `Gemini photo check returned HTTP ${res.status}`
      );
    }

    if (!res.ok) {
      throw new RetryableProviderError(
        `Gemini photo check failed with HTTP ${res.status}`
      );
    }

    const data = await res.json();
    const content = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    const parsed = JSON.parse(content || '{"passed":true,"issues":[]}') as {
      passed?: boolean;
      issues?: Array<{ code?: string; message?: string }>;
    };

    const reasons: CorrectionReason[] = (parsed.issues ?? []).map((i) => ({
      code: i.code || "PHOTO_QUALITY",
      field: "photo",
      message: i.message || "Please upload a clearer portrait photo.",
    }));

    return {
      configured: true,
      passed: Boolean(parsed.passed) && reasons.length === 0,
      reasons,
    };
  }

  if (provider === "custom_http") {
    const endpoint = process.env.PHOTO_AI_ENDPOINT;
    if (!endpoint) {
      return { configured: false, passed: true, reasons: [] };
    }

    let res: Response;
    try {
      const base64 = Buffer.from(photoBytes).toString("base64");
      res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          image_base64: base64,
          mime_type: mimeType,
          checks: ["blur", "lighting", "framing", "multiple_faces"],
        }),
        signal: AbortSignal.timeout(15000),
      });
    } catch (err) {
      throw new RetryableProviderError(
        `Photo AI provider network error: ${
          err instanceof Error ? err.message : "timeout"
        }`
      );
    }

    if (res.status >= 500 || res.status === 429) {
      throw new RetryableProviderError(
        `Photo AI provider returned HTTP ${res.status}`
      );
    }

    if (!res.ok) {
      throw new RetryableProviderError(
        `Photo AI provider error HTTP ${res.status}`
      );
    }

    const payload = (await res.json()) as {
      passed?: boolean;
      issues?: Array<{ code?: string; message?: string }>;
      normalized_image_base64?: string;
    };

    const reasons: CorrectionReason[] = (payload.issues ?? []).map((issue) => ({
      code: issue.code || "PHOTO_QUALITY",
      field: "photo",
      message:
        issue.message ||
        "Photo did not pass quality checks. Please retake in bright, even lighting.",
    }));

    return {
      configured: true,
      passed: Boolean(payload.passed) && reasons.length === 0,
      reasons,
      normalizedPhotoBytes: payload.normalized_image_base64
        ? Uint8Array.from(Buffer.from(payload.normalized_image_base64, "base64"))
        : undefined,
    };
  }

  if (provider === "openai") {
    let res: Response;
    try {
      const base64 = Buffer.from(photoBytes).toString("base64");
      res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: process.env.PHOTO_AI_MODEL || "gpt-4o-mini",
          response_format: { type: "json_object" },
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: 'Inspect this corporate ID portrait for: blur, poor lighting, bad framing (face cut off or too small), or multiple faces. Respond strictly as JSON: {"passed": boolean, "issues": [{"code": string, "message": string}]}. Give actionable, polite instructions if failed.',
                },
                {
                  type: "image_url",
                  image_url: { url: `data:${mimeType};base64,${base64}` },
                },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(20000),
      });
    } catch (err) {
      throw new RetryableProviderError(
        `OpenAI photo check network error: ${
          err instanceof Error ? err.message : "timeout"
        }`
      );
    }

    if (res.status >= 500 || res.status === 429) {
      throw new RetryableProviderError(
        `OpenAI photo check returned HTTP ${res.status}`
      );
    }

    if (!res.ok) {
      throw new RetryableProviderError(
        `OpenAI photo check failed with HTTP ${res.status}`
      );
    }

    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    const parsed = JSON.parse(content || '{"passed":true,"issues":[]}') as {
      passed?: boolean;
      issues?: Array<{ code?: string; message?: string }>;
    };

    const reasons: CorrectionReason[] = (parsed.issues ?? []).map((i) => ({
      code: i.code || "PHOTO_QUALITY",
      field: "photo",
      message: i.message || "Please upload a clearer portrait photo.",
    }));

    return {
      configured: true,
      passed: Boolean(parsed.passed) && reasons.length === 0,
      reasons,
    };
  }

  return { configured: false, passed: true, reasons: [] };
}

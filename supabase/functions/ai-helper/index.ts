import "jsr:@supabase/functions-js/edge-runtime.d.ts";

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

interface NoteContext {
  title?: string;
  topic?: string;
  content?: string;
  selectedText?: string;
}

interface RequestPayload {
  prompt?: string;
  messages?: ChatTurn[];
  noteContext?: NoteContext;
  stream?: boolean;
}

const MAX_NOTE_CHARS = 24000;
const MAX_FREE_AI_TOTAL_CHARS = 8000;
const MAX_BODY_BYTES = 120_000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 24;
const GEMINI_MODEL = "gemini-2.5-flash";
const FREE_AI_ENDPOINT =
  "https://devtoolbox-api.devtoolbox-api.workers.dev/ai/generate";
const FREE_AI_MODEL = "llama-3.2-3b-instruct";
const GROQ_TRANSCRIPTION_ENDPOINT =
  "https://api.groq.com/openai/v1/audio/transcriptions";
const GROQ_WHISPER_MODEL = "whisper-large-v3-turbo";
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 25_000;

// Sliding-window per-IP rate limiter
const ipHits = new Map<string, number[]>();

function getCorsHeaders(req: Request): {
  headers: Record<string, string>;
  allowed: boolean;
} {
  const configured = (Deno.env.get("ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const origin = req.headers.get("origin") ?? "";

  if (configured.length === 0) {
    return {
      allowed: true,
      headers: {
        "Access-Control-Allow-Origin": origin || "*",
        "Access-Control-Allow-Headers":
          "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        Vary: "Origin",
      },
    };
  }

  const allowed = !origin || configured.includes(origin);
  return {
    allowed,
    headers: {
      "Access-Control-Allow-Origin": allowed ? origin || configured[0] : "null",
      "Access-Control-Allow-Headers":
        "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      Vary: "Origin",
    },
  };
}

function checkRateLimit(req: Request): boolean {
  const forwarded = req.headers.get("x-forwarded-for") ?? "";
  const ip =
    req.headers.get("cf-connecting-ip") ||
    forwarded.split(",")[0]?.trim() ||
    "anonymous";
  const now = Date.now();
  const prev = (ipHits.get(ip) ?? []).filter(
    (t) => now - t < RATE_LIMIT_WINDOW_MS
  );
  if (prev.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipHits.set(ip, prev);
    return false;
  }
  prev.push(now);
  ipHits.set(ip, prev);

  // Periodic cleanup to bound memory
  if (ipHits.size > 500) {
    for (const [key, timestamps] of ipHits) {
      const active = timestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
      if (active.length === 0) ipHits.delete(key);
      else ipHits.set(key, active);
    }
  }
  return true;
}

function jsonResponse(
  body: unknown,
  status: number,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      Connection: "keep-alive",
    },
  });
}

function buildSystemInstruction(
  noteContext?: NoteContext,
  maxChars = MAX_NOTE_CHARS
): string {
  const noteTitle = (noteContext?.title ?? "").trim() || "Untitled Note";
  const noteTopic = (noteContext?.topic ?? "").trim() || "General";
  const selectedText = (noteContext?.selectedText ?? "").trim();
  const rawContent = (noteContext?.content ?? "").trim();
  const noteContent =
    rawContent.length > maxChars
      ? `${rawContent.slice(0, maxChars)}\n\n[Note truncated for length]`
      : rawContent;

  const lines = [
    "You are Folio AI, a friendly, easy-to-understand study and writing assistant embedded inside a minimalist notes app.",
    "Always explain things clearly using simple, everyday vocabulary at CEFR A1 to B2 level. Avoid complex, obscure, or overly academic words.",
    "If the note contains a difficult or technical term, explain it in plain, simple words with a short everyday example.",
    "Keep sentences short and easy to follow, using simple bullet points when helpful.",
    "Do not wrap plain numbers (such as 5 or 10) in $...$ LaTeX delimiters. Write plain numbers normally, and only use $...$ or $$...$$ for actual mathematical expressions, equations, fractions, or symbols.",
    "Help the user understand the note's topic, clarify concepts, summarize, quiz them, or answer questions about the note's text.",
    "Stay grounded in the note when the user asks about it, and clearly expand with helpful background knowledge when asked about the topic.",
    "If the note is written in Urdu or Arabic, respond naturally in simple, easy-to-understand wording in the same language unless the user asks in English.",
    "",
    `Note Title: ${noteTitle}`,
    `Folder / Topic: ${noteTopic}`,
  ];

  if (selectedText) {
    lines.push(`Highlighted Selection:\n"""\n${selectedText.slice(0, 3000)}\n"""`);
  }
  lines.push(
    noteContent
      ? `Note Content:\n"""\n${noteContent}\n"""`
      : "Note Content: (empty note)"
  );

  return lines.join("\n");
}

function buildFreeAiMessages(
  noteContext: NoteContext | undefined,
  history: ChatTurn[],
  prompt: string
): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  const safePrompt =
    prompt.length > 2500 ? `${prompt.slice(0, 2500)}…` : prompt;

  const recentHistory: Array<{ role: "user" | "assistant"; content: string }> =
    [];
  let historyChars = 0;
  for (let i = history.length - 1; i >= 0 && recentHistory.length < 6; i--) {
    const m = history[i];
    const text =
      m.content.length > 1000 ? `${m.content.slice(0, 1000)}…` : m.content;
    if (historyChars + text.length > 3000) break;
    recentHistory.unshift({
      role: m.role === "assistant" ? "assistant" : "user",
      content: text,
    });
    historyChars += text.length;
  }

  const baseSystemLen = buildSystemInstruction(
    { ...noteContext, content: "" },
    0
  ).length;
  const remainingForNote = Math.max(
    1000,
    MAX_FREE_AI_TOTAL_CHARS - baseSystemLen - historyChars - safePrompt.length
  );

  return [
    {
      role: "system",
      content: buildSystemInstruction(noteContext, remainingForNote),
    },
    ...recentHistory,
    { role: "user", content: safePrompt },
  ];
}

function pipeUpstreamSseToNormalizedSse(
  upstreamBody: ReadableStream<Uint8Array>,
  extractDelta: (parsed: unknown) => string,
  corsHeaders: Record<string, string>
): Response {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = upstreamBody.getReader();
      let buffer = "";
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? "";

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || !line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === "[DONE]") continue;
            try {
              const parsed = JSON.parse(payload);
              const delta = extractDelta(parsed);
              if (delta) {
                controller.enqueue(
                  encoder.encode(`data: ${JSON.stringify({ delta })}\n\n`)
                );
              }
            } catch {
              // Ignore partial frames
            }
          }
        }
        buffer += decoder.decode();
        for (const rawLine of buffer.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line || !line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const parsed = JSON.parse(payload);
            const delta = extractDelta(parsed);
            if (delta) {
              controller.enqueue(
                encoder.encode(`data: ${JSON.stringify({ delta })}\n\n`)
              );
            }
          } catch {
            // Ignore trailing parse errors
          }
        }
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Stream failed";
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ error: message })}\n\n`)
        );
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      ...corsHeaders,
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

async function streamGemini(
  apiKey: string,
  systemInstruction: string,
  history: ChatTurn[],
  prompt: string,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const contents = [
    ...history.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    })),
    { role: "user", parts: [{ text: prompt }] },
  ];

  const geminiRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:streamGenerateContent?alt=sse&key=${encodeURIComponent(
      apiKey
    )}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: { temperature: 0.5, maxOutputTokens: 1500 },
      }),
    }
  );

  if (!geminiRes.ok || !geminiRes.body) {
    const errData = await geminiRes.json().catch(() => ({}));
    throw new Error(
      errData?.error?.message || `Gemini stream error (${geminiRes.status})`
    );
  }

  return pipeUpstreamSseToNormalizedSse(
    geminiRes.body,
    (parsed) => {
      const p = parsed as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      return (
        p?.candidates?.[0]?.content?.parts
          ?.map((part) => part.text ?? "")
          .join("") ?? ""
      );
    },
    corsHeaders
  );
}

function formatFreeAiPrompt(
  noteContext: NoteContext | undefined,
  history: ChatTurn[],
  prompt: string
): string {
  const messages = buildFreeAiMessages(noteContext, history, prompt);
  const systemMsg = messages.find((m) => m.role === "system")?.content ?? "";
  const turns = messages
    .filter((m) => m.role !== "system")
    .map((m) => `${m.role === "assistant" ? "Assistant" : "User"}: ${m.content}`);

  return [systemMsg, "", ...turns, "Assistant:"].join("\n");
}

async function streamFreeAi(
  noteContext: NoteContext | undefined,
  history: ChatTurn[],
  prompt: string,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const { reply } = await callFreeAi(noteContext, history, prompt);
  const encoder = new TextEncoder();
  const tokens = reply.match(/\S+\s*/g) ?? [reply];

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for (let i = 0; i < tokens.length; i += 3) {
          const delta = tokens.slice(i, i + 3).join("");
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ delta })}\n\n`)
          );
          if (i + 3 < tokens.length) {
            await new Promise((r) => setTimeout(r, 15));
          }
        }
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      } catch {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      ...corsHeaders,
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

async function callGemini(
  apiKey: string,
  systemInstruction: string,
  history: ChatTurn[],
  prompt: string
): Promise<string> {
  const contents = [
    ...history.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    })),
    {
      role: "user",
      parts: [{ text: prompt }],
    },
  ];

  const geminiRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(
      apiKey
    )}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        contents,
        generationConfig: {
          temperature: 0.5,
          maxOutputTokens: 1500,
        },
      }),
    }
  );

  const geminiData = await geminiRes.json();
  if (!geminiRes.ok) {
    throw new Error(
      geminiData?.error?.message || `Gemini API error (${geminiRes.status})`
    );
  }

  const reply =
    geminiData?.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text ?? "")
      .join("")
      .trim() || "";

  if (!reply) {
    throw new Error("Gemini returned an empty response.");
  }
  return reply;
}

async function callFreeAi(
  noteContext: NoteContext | undefined,
  history: ChatTurn[],
  prompt: string
): Promise<{ reply: string; model: string }> {
  const formattedPrompt = formatFreeAiPrompt(noteContext, history, prompt);

  const res = await fetch(FREE_AI_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    body: JSON.stringify({ prompt: formattedPrompt }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      data?.error?.message ||
        data?.error ||
        `Free AI provider error (${res.status})`
    );
  }

  const reply = String(
    data?.response ?? data?.choices?.[0]?.message?.content ?? ""
  ).trim();
  if (!reply) {
    throw new Error("Free AI returned an empty response.");
  }
  return { reply, model: String(data?.model || FREE_AI_MODEL) };
}

async function handleGroqTranscription(
  req: Request,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const groqApiKey = Deno.env.get("GROQ_API_KEY")?.trim();
  if (!groqApiKey) {
    return jsonResponse(
      {
        error: "MISSING_GROQ_KEY",
        message: "GROQ_API_KEY is not configured on the server.",
      },
      503,
      corsHeaders
    );
  }

  const contentLength = Number(req.headers.get("content-length") ?? "0");
  if (contentLength > MAX_AUDIO_BYTES) {
    return jsonResponse({ error: "Audio file too large" }, 413, corsHeaders);
  }

  let incomingForm: FormData;
  try {
    incomingForm = await req.formData();
  } catch {
    return jsonResponse({ error: "Invalid multipart form data" }, 400, corsHeaders);
  }

  const file = incomingForm.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return jsonResponse({ error: "Audio file is required" }, 400, corsHeaders);
  }
  if (file.size > MAX_AUDIO_BYTES) {
    return jsonResponse({ error: "Audio file too large" }, 413, corsHeaders);
  }

  const groqForm = new FormData();
  groqForm.append("file", file, file.name || "voice.webm");
  groqForm.append("model", GROQ_WHISPER_MODEL);
  groqForm.append("response_format", "json");

  try {
    const res = await fetch(GROQ_TRANSCRIPTION_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${groqApiKey}`,
      },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      body: groqForm,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return jsonResponse(
        {
          error: "GROQ_ERROR",
          message:
            data?.error?.message ||
            data?.message ||
            `Groq transcription error (${res.status})`,
        },
        res.status === 429 ? 429 : 502,
        corsHeaders
      );
    }

    const text = typeof data?.text === "string" ? data.text.trim() : "";
    return jsonResponse({ text, model: GROQ_WHISPER_MODEL }, 200, corsHeaders);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Transcription failed";
    return jsonResponse({ error: "GROQ_ERROR", message }, 502, corsHeaders);
  }
}

Deno.serve(async (req: Request) => {
  const { headers: corsHeaders, allowed } = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { status: allowed ? 200 : 403, headers: corsHeaders });
  }

  if (!allowed) {
    return jsonResponse({ error: "Origin not allowed" }, 403, corsHeaders);
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, corsHeaders);
  }

  if (!checkRateLimit(req)) {
    return jsonResponse(
      {
        error: "RATE_LIMITED",
        message: "Too many AI requests. Please wait a minute and try again.",
      },
      429,
      corsHeaders
    );
  }

  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    return handleGroqTranscription(req, corsHeaders);
  }

  const contentLength = Number(req.headers.get("content-length") ?? "0");
  if (contentLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: "Payload too large" }, 413, corsHeaders);
  }

  let payload: RequestPayload;
  try {
    const rawBody = await req.text();
    if (rawBody.length > MAX_BODY_BYTES) {
      return jsonResponse({ error: "Payload too large" }, 413, corsHeaders);
    }
    payload = JSON.parse(rawBody) as RequestPayload;
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400, corsHeaders);
  }

  const prompt = (payload.prompt ?? "").trim();
  if (!prompt) {
    return jsonResponse({ error: "Prompt is required" }, 400, corsHeaders);
  }

  const history = Array.isArray(payload.messages)
    ? payload.messages.slice(-12)
    : [];

  const apiKey = Deno.env.get("GEMINI_API_KEY");

  try {
    if (payload.stream) {
      if (apiKey) {
        try {
          const systemInstruction = buildSystemInstruction(payload.noteContext);
          return await streamGemini(
            apiKey,
            systemInstruction,
            history,
            prompt,
            corsHeaders
          );
        } catch {
          // Fall back to Free AI if Gemini fails
        }
      }
      return await streamFreeAi(payload.noteContext, history, prompt, corsHeaders);
    }

    if (apiKey) {
      try {
        const systemInstruction = buildSystemInstruction(payload.noteContext);
        const reply = await callGemini(apiKey, systemInstruction, history, prompt);
        return jsonResponse({ reply, model: GEMINI_MODEL }, 200, corsHeaders);
      } catch {
        // Fall back to Free AI if Gemini fails
      }
    }

    const { reply, model } = await callFreeAi(
      payload.noteContext,
      history,
      prompt
    );
    return jsonResponse({ reply, model }, 200, corsHeaders);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return jsonResponse({ error: "AI_ERROR", message }, 502, corsHeaders);
  }
});

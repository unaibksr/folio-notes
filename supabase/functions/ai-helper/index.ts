import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

interface NoteContext {
  title?: string;
  topic?: string;
  content?: string;
}

interface RequestPayload {
  prompt?: string;
  messages?: ChatTurn[];
  noteContext?: NoteContext;
}

const MAX_NOTE_CHARS = 24000;
const MAX_FREE_AI_TOTAL_CHARS = 14000;
const GEMINI_MODEL = "gemini-2.5-flash";
const FREE_AI_ENDPOINT = "https://text.pollinations.ai/openai";
const FREE_AI_MODEL = "openai-fast";

function jsonResponse(body: unknown, status = 200): Response {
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
  const rawContent = (noteContext?.content ?? "").trim();
  const noteContent =
    rawContent.length > maxChars
      ? `${rawContent.slice(0, maxChars)}\n\n[Note truncated for length]`
      : rawContent;

  return [
    "You are Folio AI, a friendly, easy-to-understand study and writing assistant embedded inside a minimalist notes app.",
    "Always explain things clearly using simple, everyday vocabulary at CEFR A1 to B2 level. Avoid complex, obscure, or overly academic words.",
    "If the note contains a difficult or technical term, explain it in plain, simple words with a short everyday example.",
    "Keep sentences short and easy to follow, using simple bullet points when helpful.",
    "Help the user understand the note's topic, clarify concepts, summarize, or answer questions about the note's text.",
    "Stay grounded in the note when the user asks about it, and clearly expand with helpful background knowledge when asked about the topic.",
    "If the note is written in Urdu or Arabic, respond naturally in simple, easy-to-understand wording in the same language unless the user asks in English.",
    "",
    `Note Title: ${noteTitle}`,
    `Folder / Topic: ${noteTopic}`,
    noteContent ? `Note Content:\n"""\n${noteContent}\n"""` : "Note Content: (empty note)",
  ].join("\n");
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
  const messages = buildFreeAiMessages(noteContext, history, prompt);

  const res = await fetch(FREE_AI_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: FREE_AI_MODEL,
      messages,
      temperature: 0.5,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      data?.error?.message || `Free AI provider error (${res.status})`
    );
  }

  const reply = String(data?.choices?.[0]?.message?.content ?? "").trim();
  if (!reply) {
    throw new Error("Free AI returned an empty response.");
  }
  return { reply, model: String(data?.model || FREE_AI_MODEL) };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  let payload: RequestPayload;
  try {
    payload = (await req.json()) as RequestPayload;
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  const prompt = (payload.prompt ?? "").trim();
  if (!prompt) {
    return jsonResponse({ error: "Prompt is required" }, 400);
  }

  const history = Array.isArray(payload.messages)
    ? payload.messages.slice(-12)
    : [];

  const apiKey = Deno.env.get("GEMINI_API_KEY");

  try {
    if (apiKey) {
      const systemInstruction = buildSystemInstruction(payload.noteContext);
      const reply = await callGemini(apiKey, systemInstruction, history, prompt);
      return jsonResponse({ reply, model: GEMINI_MODEL }, 200);
    }

    const { reply, model } = await callFreeAi(
      payload.noteContext,
      history,
      prompt
    );
    return jsonResponse({ reply, model }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return jsonResponse({ error: "AI_ERROR", message }, 502);
  }
});

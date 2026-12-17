import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockSupabaseState = vi.hoisted(() => ({
  isSupabaseConfigured: false,
  supabaseUrl: 'https://example.supabase.co',
  supabaseAnonKey: 'anon-key',
  getSession: vi.fn(async () => ({ data: { session: null } })),
}));

vi.mock('../src/services/supabaseClient', () => ({
  get isSupabaseConfigured() {
    return mockSupabaseState.isSupabaseConfigured;
  },
  get supabaseUrl() {
    return mockSupabaseState.supabaseUrl;
  },
  get supabaseAnonKey() {
    return mockSupabaseState.supabaseAnonKey;
  },
  supabase: {
    auth: {
      getSession: mockSupabaseState.getSession,
    },
  },
}));

import {
  AiError,
  askNoteAi,
  resetAiServiceState,
  setStoredGeminiApiKey,
  setStoredGroqApiKey,
  transcribeAudioWithGroq,
} from '../src/services/aiService';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

describe('aiService', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetAiServiceState();
    mockSupabaseState.isSupabaseConfigured = false;
    vi.stubEnv('VITE_GROQ_API_KEY', '');
    vi.stubGlobal('sessionStorage', createMemoryStorage());
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('falls back to free AI when Edge Function returns 502 and caches cooldown', async () => {
    mockSupabaseState.isSupabaseConfigured = true;
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'AI_ERROR', message: 'Bad model' }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ response: 'First reply' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ response: 'Second reply' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
    globalThis.fetch = fetchMock;

    const first = await askNoteAi({
      prompt: 'Summarize',
      messages: [],
      noteContext: { title: 'Bio', content: 'Cells divide.' },
    });
    expect(first).toBe('First reply');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Second call skips Edge Function during cooldown and hits free AI directly
    const second = await askNoteAi({
      prompt: 'Quiz me',
      messages: [],
      noteContext: { title: 'Bio', content: 'Cells divide.' },
    });
    expect(second).toBe('Second reply');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('retries free AI once on transient 503 or empty response', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response('Service unavailable', { status: 503 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ response: 'Recovered reply' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
    globalThis.fetch = fetchMock;

    const tokens: string[] = [];
    const reply = await askNoteAi({
      prompt: 'Explain',
      messages: [],
      noteContext: { title: 'Note', content: 'Content' },
      onToken: (t) => tokens.push(t),
    });

    expect(reply).toBe('Recovered reply');
    expect(tokens).toEqual(['Recovered reply']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('progressively streams multi-word free AI JSON responses in chunks', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({ response: 'One two three four five six seven' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }
      )
    );
    globalThis.fetch = fetchMock;

    const tokens: string[] = [];
    const reply = await askNoteAi({
      prompt: 'Count',
      messages: [],
      noteContext: { title: 'Note', content: 'Numbers' },
      onToken: (t) => tokens.push(t),
    });

    expect(reply).toBe('One two three four five six seven');
    expect(tokens.length).toBeGreaterThan(1);
    expect(tokens[tokens.length - 1]).toBe('One two three four five six seven');
  });

  it('does not retry on 429 rate-limit and throws AiError', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('Too many requests', { status: 429 }));
    globalThis.fetch = fetchMock;

    await expect(
      askNoteAi({
        prompt: 'Explain',
        messages: [],
        noteContext: { title: 'Note', content: 'Content' },
      })
    ).rejects.toBeInstanceOf(AiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reads trailing SSE frame without final newline in Gemini direct stream', async () => {
    setStoredGeminiApiKey('test-key');
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"candidates":[{"content":{"parts":[{"text":"Hello "}]}}]}\n\n'
          )
        );
        controller.enqueue(
          encoder.encode(
            'data: {"candidates":[{"content":{"parts":[{"text":"world!"}]}}]}'
          )
        );
        controller.close();
      },
    });

    globalThis.fetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      })
    );

    const streamed: string[] = [];
    const reply = await askNoteAi({
      prompt: 'Hi',
      messages: [],
      noteContext: { title: 'Note', content: 'Hello' },
      onToken: (t) => streamed.push(t),
    });

    expect(reply).toBe('Hello world!');
    expect(streamed).toEqual(['Hello ', 'Hello world!']);
  });

  it('transcribes audio directly via Groq when session Groq key is set', async () => {
    setStoredGroqApiKey('gsk_test_123');
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ text: '  Explain photosynthesis simply  ' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    globalThis.fetch = fetchMock;

    const audioBlob = new Blob(['audio-bytes'], { type: 'audio/webm' });
    const text = await transcribeAudioWithGroq({ audioBlob });

    expect(text).toBe('Explain photosynthesis simply');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.groq.com/openai/v1/audio/transcriptions');
    expect((init?.headers as Record<string, string>)?.Authorization).toBe(
      'Bearer gsk_test_123'
    );
  });

  it('falls back to Supabase Edge Function for Groq transcription when no local key', async () => {
    mockSupabaseState.isSupabaseConfigured = true;
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ text: 'Summarize my notes' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    globalThis.fetch = fetchMock;

    const audioBlob = new Blob(['audio-bytes'], { type: 'audio/mp4' });
    const text = await transcribeAudioWithGroq({ audioBlob });

    expect(text).toBe('Summarize my notes');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://example.supabase.co/functions/v1/ai-helper'
    );
  });

  it('throws MISSING_API_KEY when no Groq key or Supabase endpoint is available', async () => {
    const audioBlob = new Blob(['audio-bytes'], { type: 'audio/webm' });
    await expect(transcribeAudioWithGroq({ audioBlob })).rejects.toMatchObject({
      code: 'MISSING_API_KEY',
    });
  });
});

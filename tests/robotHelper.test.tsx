// @vitest-environment happy-dom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { AiMessage } from '../src/services/aiService';

const mockAi = vi.hoisted(() => ({
  askNoteAi: vi.fn(),
  transcribeAudioWithGroq: vi.fn(),
  getStoredGeminiApiKey: vi.fn(() => ''),
  setStoredGeminiApiKey: vi.fn(),
  getStoredGroqApiKey: vi.fn(() => ''),
  setStoredGroqApiKey: vi.fn(),
}));

const mockDb = vi.hoisted(() => ({
  getAiChatHistory: vi.fn(async (): Promise<AiMessage[]> => []),
  saveAiChatHistory: vi.fn(async () => {}),
  clearAiChatHistory: vi.fn(async () => {}),
}));

const mockSpeech = vi.hoisted(() => ({
  speakText: vi.fn(() => true),
  stopSpeech: vi.fn(),
}));

vi.mock('../src/services/aiService', () => ({
  AiError: class AiError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.name = 'AiError';
      this.code = code;
    }
  },
  askNoteAi: mockAi.askNoteAi,
  transcribeAudioWithGroq: mockAi.transcribeAudioWithGroq,
  getStoredGeminiApiKey: mockAi.getStoredGeminiApiKey,
  setStoredGeminiApiKey: mockAi.setStoredGeminiApiKey,
  getStoredGroqApiKey: mockAi.getStoredGroqApiKey,
  setStoredGroqApiKey: mockAi.setStoredGroqApiKey,
}));

vi.mock('../src/db/indexedDb', () => ({
  getAiChatHistory: mockDb.getAiChatHistory,
  saveAiChatHistory: mockDb.saveAiChatHistory,
  clearAiChatHistory: mockDb.clearAiChatHistory,
}));

vi.mock('../src/utils/speech', () => ({
  speakText: mockSpeech.speakText,
  stopSpeech: mockSpeech.stopSpeech,
}));

import { RobotHelper } from '../src/components/AI/RobotHelper';

describe('RobotHelper component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
  });

  it('sends a quick prompt, renders the streamed reply, regenerates, and reads aloud', async () => {
    mockAi.askNoteAi
      .mockImplementationOnce(async ({ onToken }) => {
        onToken?.('First ');
        onToken?.('First answer.');
        return 'First answer.';
      })
      .mockImplementationOnce(async ({ onToken }) => {
        onToken?.('Regenerated answer.');
        return 'Regenerated answer.';
      });

    render(
      <RobotHelper
        noteId="note-1"
        noteTitle="Biology 101"
        noteContent="Cells are the basic unit of life."
        isFullscreen={false}
      />
    );

    fireEvent.click(screen.getByLabelText('Toggle Folio AI Robot Helper'));
    fireEvent.click(screen.getByText('Summarize note'));

    await waitFor(() => {
      expect(screen.getByText('First answer.')).toBeTruthy();
    });

    // Read aloud button triggers speakText
    fireEvent.click(screen.getByTitle('Read aloud'));
    expect(mockSpeech.speakText).toHaveBeenCalledWith(
      'First answer.',
      expect.any(Object)
    );
    expect(screen.getByTitle('Stop reading aloud')).toBeTruthy();

    fireEvent.click(screen.getByTitle('Stop reading aloud'));
    expect(mockSpeech.stopSpeech).toHaveBeenCalled();

    // Regenerate replaces the assistant reply using the same prompt
    fireEvent.click(screen.getByTitle('Regenerate reply'));
    await waitFor(() => {
      expect(screen.getByText('Regenerated answer.')).toBeTruthy();
    });
    expect(mockAi.askNoteAi).toHaveBeenCalledTimes(2);
  });

  it('preserves partial streamed text when the user clicks Stop', async () => {
    mockAi.askNoteAi.mockImplementationOnce(
      ({ onToken, signal }: { onToken?: (s: string) => void; signal?: AbortSignal }) =>
        new Promise<string>((_resolve, reject) => {
          onToken?.('Partial streamed output');
          signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        })
    );

    render(
      <RobotHelper
        noteId="note-2"
        noteTitle="Physics"
        noteContent="Force equals mass times acceleration."
        isFullscreen={false}
      />
    );

    fireEvent.click(screen.getByLabelText('Toggle Folio AI Robot Helper'));
    const input = screen.getByPlaceholderText(/Ask about this topic/i);
    fireEvent.change(input, { target: { value: 'Explain F=ma' } });
    fireEvent.click(screen.getByLabelText('Send message'));

    await waitFor(() => {
      expect(screen.getByText('Partial streamed output')).toBeTruthy();
    });

    fireEvent.click(screen.getByLabelText('Stop generating'));

    await waitFor(() => {
      expect(screen.queryByLabelText('Stop generating')).toBeNull();
    });

    expect(screen.getByText('Partial streamed output')).toBeTruthy();
    expect(mockDb.saveAiChatHistory).toHaveBeenLastCalledWith(
      'note-2',
      expect.arrayContaining([
        expect.objectContaining({ role: 'user', content: 'Explain F=ma' }),
        expect.objectContaining({
          role: 'assistant',
          content: 'Partial streamed output',
        }),
      ])
    );
  });
});

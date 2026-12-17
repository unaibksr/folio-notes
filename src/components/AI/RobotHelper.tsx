import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Bot,
  Check,
  Copy,
  FilePlus2,
  KeyRound,
  Loader2,
  Maximize2,
  Minimize2,
  Quote,
  RotateCcw,
  Send,
  Settings,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  clearAiChatHistory,
  getAiChatHistory,
  saveAiChatHistory,
} from '../../db/indexedDb';
import {
  AiError,
  type AiMessage,
  askNoteAi,
  getStoredGeminiApiKey,
  setStoredGeminiApiKey,
} from '../../services/aiService';
import { useBackHandler } from '../../hooks/useBackHandler';
import { aiMarkdownToHtml } from '../../utils/markdown';

export interface RobotHelperHandle {
  askAboutSelection: (selectedText: string) => void;
}

interface RobotHelperProps {
  noteId: string;
  noteTitle: string;
  noteTopic?: string;
  noteContent: string;
  isFullscreen: boolean;
  onInsertIntoNote?: (markdown: string) => void;
}

const QUICK_PROMPTS = [
  { label: 'Summarize note', prompt: 'Summarize this note clearly with short bullet points.' },
  { label: 'Difficult words', prompt: 'Explain the difficult or technical words in this note in simple language with examples.' },
  { label: 'Quiz me (5 MCQs)', prompt: 'Create a 5-question multiple-choice study quiz based on this note, with an answer key at the bottom.' },
  { label: 'Study flashcards', prompt: 'Turn the key concepts of this note into concise Q&A study flashcards.' },
  { label: 'Simple examples', prompt: 'Give me simple, everyday real-life examples to understand the ideas in this note.' },
];

function createMessageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const AiMarkdownContent: React.FC<{
  content: string;
  isFullscreen?: boolean;
}> = React.memo(({ content, isFullscreen = false }) => {
  const html = useMemo(() => {
    try {
      return aiMarkdownToHtml(content);
    } catch {
      return '';
    }
  }, [content]);

  if (!html && content.trim()) {
    return (
      <div
        dir="auto"
        className={`ai-markdown whitespace-pre-wrap${isFullscreen ? ' ai-markdown--fullscreen' : ''}`}
      >
        {content}
      </div>
    );
  }

  return (
    <div
      dir="auto"
      className={`ai-markdown${isFullscreen ? ' ai-markdown--fullscreen' : ''}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
});
AiMarkdownContent.displayName = 'AiMarkdownContent';

export const RobotHelper = forwardRef<RobotHelperHandle, RobotHelperProps>(
  (
    {
      noteId,
      noteTitle,
      noteTopic,
      noteContent,
      isFullscreen,
      onInsertIntoNote,
    },
    ref
  ) => {
    const [isOpen, setIsOpen] = useState(false);
    const [isAiFullscreen, setIsAiFullscreen] = useState(false);
    const [showSettings, setShowSettings] = useState(false);

    const [apiKeyInput, setApiKeyInput] = useState(() =>
      getStoredGeminiApiKey()
    );
    const [hasSavedKey, setHasSavedKey] = useState(() =>
      Boolean(getStoredGeminiApiKey())
    );
    const [input, setInput] = useState('');
    const [selectedExcerpt, setSelectedExcerpt] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [insertedId, setInsertedId] = useState<string | null>(null);
    const [chatsByNote, setChatsByNote] = useState<Record<string, AiMessage[]>>(
      {}
    );

    const loadedNoteIdsRef = useRef<Set<string>>(new Set());
    const chatsByNoteRef = useRef<Record<string, AiMessage[]>>({});
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const abortControllerRef = useRef<AbortController | null>(null);

    useEffect(() => {
      chatsByNoteRef.current = chatsByNote;
    }, [chatsByNote]);

    const messages = chatsByNote[noteId] ?? [];

    // Hydrate persisted AI study chat for this note from IndexedDB
    useEffect(() => {
      let cancelled = false;
      if (!noteId || loadedNoteIdsRef.current.has(noteId)) return;
      loadedNoteIdsRef.current.add(noteId);

      void getAiChatHistory(noteId).then((saved) => {
        if (cancelled || saved.length === 0) return;
        setChatsByNote((prev) => {
          if ((prev[noteId]?.length ?? 0) > 0) return prev;
          return { ...prev, [noteId]: saved };
        });
      });

      return () => {
        cancelled = true;
      };
    }, [noteId]);

    useEffect(() => {
      setSelectedExcerpt(null);
      return () => {
        abortControllerRef.current?.abort();
      };
    }, [noteId]);

    useEffect(() => {
      if (isOpen && !showSettings) {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }
    }, [messages.length, isLoading, isOpen, showSettings]);

    useEffect(() => {
      if (isOpen && !showSettings) {
        const timer = window.setTimeout(() => inputRef.current?.focus(), 80);
        return () => window.clearTimeout(timer);
      }
    }, [isOpen, showSettings]);

    useEffect(() => {
      if (!isOpen || !isAiFullscreen) return;
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setIsAiFullscreen(false);
        }
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, isAiFullscreen]);

    const handleStopStreaming = () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };

    const handleSend = useCallback(
      async (overridePrompt?: string, overrideSelection?: string) => {
        const promptText = (overridePrompt ?? input).trim();
        if (!promptText || isLoading) return;

        const activeSelection =
          overrideSelection !== undefined ? overrideSelection : selectedExcerpt;

        const userMsg: AiMessage = {
          id: createMessageId(),
          role: 'user',
          content: promptText,
          timestamp: Date.now(),
        };
        const assistantMsgId = createMessageId();
        const assistantPlaceholder: AiMessage = {
          id: assistantMsgId,
          role: 'assistant',
          content: '',
          timestamp: Date.now(),
        };

        const targetNoteId = noteId;
        const previousMessages = chatsByNoteRef.current[targetNoteId] ?? [];
        setChatsByNote((prev) => ({
          ...prev,
          [targetNoteId]: [...previousMessages, userMsg, assistantPlaceholder],
        }));
        if (!overridePrompt) {
          setInput('');
        }
        setSelectedExcerpt(null);
        setErrorMsg(null);
        setIsLoading(true);

        const controller = new AbortController();
        abortControllerRef.current = controller;

        try {
          const reply = await askNoteAi({
            prompt: promptText,
            messages: previousMessages,
            noteContext: {
              title: noteTitle,
              topic: noteTopic,
              content: noteContent,
              selectedText: activeSelection || undefined,
            },
            signal: controller.signal,
            onToken: (accumulated) => {
              setChatsByNote((prev) => {
                const list = prev[targetNoteId] ?? [];
                return {
                  ...prev,
                  [targetNoteId]: list.map((m) =>
                    m.id === assistantMsgId ? { ...m, content: accumulated } : m
                  ),
                };
              });
            },
          });

          if (!reply || !reply.trim()) {
            throw new AiError(
              'API_ERROR',
              'The AI returned an empty response. Please try again.'
            );
          }

          const finalList = [
            ...previousMessages,
            userMsg,
            { ...assistantPlaceholder, content: reply },
          ];
          setChatsByNote((prev) => ({
            ...prev,
            [targetNoteId]: finalList,
          }));
          void saveAiChatHistory(targetNoteId, finalList);
        } catch (err) {
          const isAbort =
            controller.signal.aborted &&
            ((err instanceof DOMException && err.name === 'AbortError') ||
              (err instanceof Error && err.name === 'AbortError'));

          setChatsByNote((prev) => {
            const list = prev[targetNoteId] ?? [];
            const cleaned = list.filter(
              (m) => m.id !== assistantMsgId || m.content.trim().length > 0
            );
            void saveAiChatHistory(targetNoteId, cleaned);
            return {
              ...prev,
              [targetNoteId]: cleaned,
            };
          });

          if (!isAbort) {
            if (err instanceof AiError && err.code === 'MISSING_API_KEY') {
              setShowSettings(true);
              setErrorMsg(err.message);
            } else {
              setErrorMsg(
                err instanceof Error ? err.message : 'Failed to get a response.'
              );
            }
          }
        } finally {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
          setIsLoading(false);
        }
      },
      [
        input,
        isLoading,
        selectedExcerpt,
        noteId,
        noteTitle,
        noteTopic,
        noteContent,
      ]
    );

    useImperativeHandle(
      ref,
      () => ({
        askAboutSelection(rawSelected: string) {
          const clean = rawSelected.replace(/\s+/g, ' ').trim();
          if (!clean) return;
          const clipped = clean.length > 600 ? `${clean.slice(0, 600)}…` : clean;
          setIsOpen(true);
          setShowSettings(false);
          setSelectedExcerpt(clipped);
          if (!isLoading) {
            void handleSend(
              `Explain this selected part simply:\n"${clipped}"`,
              clipped
            );
          }
        },
      }),
      [isLoading, handleSend]
    );

    const handleSaveApiKey = (e: React.FormEvent) => {
      e.preventDefault();
      setStoredGeminiApiKey(apiKeyInput);
      const saved = Boolean(apiKeyInput.trim());
      setHasSavedKey(saved);
      setErrorMsg(null);
      setShowSettings(false);
    };

    const handleClearApiKey = () => {
      setApiKeyInput('');
      setStoredGeminiApiKey('');
      setHasSavedKey(false);
    };

    const handleCopy = async (id: string, text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedId(id);
        window.setTimeout(
          () => setCopiedId((cur) => (cur === id ? null : cur)),
          1500
        );
      } catch {
        // ignore clipboard error
      }
    };

    const handleInsert = (id: string, text: string, msgIndex: number) => {
      if (!onInsertIntoNote || !text.trim()) return;
      let questionHeading = '';
      for (let i = msgIndex - 1; i >= 0; i--) {
        if (messages[i]?.role === 'user' && messages[i].content.trim()) {
          questionHeading = messages[i].content
            .replace(/\s+/g, ' ')
            .slice(0, 80)
            .trim();
          break;
        }
      }
      const formatted = questionHeading
        ? `## ${questionHeading}\n\n${text.trim()}`
        : `## AI Note\n\n${text.trim()}`;
      onInsertIntoNote(formatted);
      setInsertedId(id);
      window.setTimeout(
        () => setInsertedId((cur) => (cur === id ? null : cur)),
        1500
      );
    };

    const handleClearChat = () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      setChatsByNote((prev) => {
        const next = { ...prev };
        delete next[noteId];
        return next;
      });
      void clearAiChatHistory(noteId);
      setErrorMsg(null);
    };

    const handleRetryLast = () => {
      if (isLoading) return;
      const current = chatsByNoteRef.current[noteId] ?? [];
      const last = current[current.length - 1];
      if (!last || last.role !== 'user') return;
      const trimmedHistory = current.slice(0, -1);
      chatsByNoteRef.current = {
        ...chatsByNoteRef.current,
        [noteId]: trimmedHistory,
      };
      setChatsByNote((prev) => ({
        ...prev,
        [noteId]: trimmedHistory,
      }));
      void handleSend(last.content);
    };

    useBackHandler(isOpen, () => setIsOpen(false));
    useBackHandler(isOpen && isAiFullscreen, () => setIsAiFullscreen(false));
    useBackHandler(isOpen && showSettings, () => setShowSettings(false));

    const bottomOffsetClass = isFullscreen
      ? 'bottom-[max(1.5rem,env(safe-area-inset-bottom))]'
      : 'bottom-[max(2.75rem,calc(env(safe-area-inset-bottom)+2.25rem))]';

    const panelBottomClass = isFullscreen
      ? 'bottom-[max(5rem,calc(env(safe-area-inset-bottom)+3.75rem))]'
      : 'bottom-[max(6.25rem,calc(env(safe-area-inset-bottom)+5.5rem))]';

    return (
      <>
        {/* AI Helper Chat Panel */}
        {isOpen && (
          <div
            className={
              isAiFullscreen
                ? 'fixed inset-0 z-[60] flex flex-col folio-modal-surface overflow-hidden no-print'
                : `fixed sm:absolute inset-x-3 sm:inset-x-auto sm:left-6 ${panelBottomClass} sm:w-[390px] max-h-[min(72dvh,560px)] z-50 flex flex-col rounded-2xl border border-[var(--border-color)] folio-modal-surface shadow-2xl overflow-hidden no-print`
            }
            role="dialog"
            aria-label="Folio AI Robot Helper"
          >
            {/* Header */}
            <div className="px-3.5 py-2.5 border-b border-[var(--border-color)] bg-[var(--bg-secondary)]/75 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/30 flex items-center justify-center text-[var(--accent-strong)] shrink-0">
                  <Bot className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                    <span>Folio AI</span>
                    <Sparkles className="w-3 h-3 text-[var(--accent-strong)]" />
                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-medium bg-[var(--accent-soft)] text-[var(--accent-strong)]">
                      {hasSavedKey ? 'Session Key · Gemini' : 'Streaming'}
                    </span>
                  </div>
                  <p className="text-[10px] text-[var(--text-muted)] truncate">
                    {noteTitle.trim() || 'Untitled Note'}
                    {noteTopic ? ` · ${noteTopic}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {messages.length > 0 && !showSettings && (
                  <button
                    type="button"
                    onClick={handleClearChat}
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                    title="Clear conversation"
                    aria-label="Clear conversation"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsAiFullscreen((f) => !f)}
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                    isAiFullscreen
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]'
                  }`}
                  title={
                    isAiFullscreen ? 'Exit full screen' : 'Read in full screen'
                  }
                  aria-label={
                    isAiFullscreen ? 'Exit full screen' : 'Read in full screen'
                  }
                >
                  {isAiFullscreen ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowSettings((s) => !s)}
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                    showSettings
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]'
                  }`}
                  title="AI Settings"
                  aria-label="AI Settings"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer"
                  title="Close"
                  aria-label="Close AI Helper"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Settings View */}
            {showSettings ? (
              <div className="p-4 space-y-4 text-xs overflow-y-auto overscroll-y-contain">
                <form onSubmit={handleSaveApiKey} className="space-y-2.5">
                  <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-color)]">
                    <KeyRound className="w-4 h-4 text-[var(--accent-strong)] shrink-0 mt-0.5" />
                    <div className="space-y-1 text-[var(--text-secondary)] leading-relaxed">
                      <p className="font-medium text-[var(--text-primary)]">
                        Optional Personal Gemini Key (Session-Only)
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Folio AI works automatically with no key. If you enter a
                        personal Gemini API key, it is stored only in{' '}
                        <code>sessionStorage</code> for this tab session.
                      </p>
                    </div>
                  </div>

                  <input
                    type="password"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder="AIza... (optional)"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/60 outline-none focus:border-[var(--accent)]"
                  />

                  <div className="flex items-center justify-between gap-2">
                    {hasSavedKey ? (
                      <button
                        type="button"
                        onClick={handleClearApiKey}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                      >
                        Remove session key
                      </button>
                    ) : (
                      <span />
                    )}
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowSettings(false)}
                        className="px-3 py-1.5 rounded-lg border border-[var(--border-color)] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer"
                      >
                        Close
                      </button>
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white font-medium hover:opacity-90 transition-opacity cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            ) : (
              <>
                {/* Messages Body */}
                <div className="flex-1 overflow-y-auto overscroll-y-contain p-3.5 min-h-[180px]">
                  <div
                    className={`space-y-3 ${
                      isAiFullscreen ? 'max-w-3xl mx-auto w-full' : ''
                    }`}
                  >
                    {messages.length === 0 ? (
                      <div className="space-y-3 py-2">
                        <p
                          className={`text-[var(--text-secondary)] leading-relaxed ${
                            isAiFullscreen ? 'text-base' : 'text-xs'
                          }`}
                        >
                          Ask me anything about{' '}
                          <strong className="text-[var(--text-primary)]">
                            {noteTitle.trim() || 'this note'}
                          </strong>
                          —or highlight any sentence in the note and click{' '}
                          <strong>Ask AI</strong>.
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {QUICK_PROMPTS.map((q) => (
                            <button
                              key={q.label}
                              type="button"
                              onClick={() => void handleSend(q.prompt)}
                              disabled={isLoading}
                              className={`rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)]/80 hover:border-[var(--accent)]/50 hover:bg-[var(--accent-soft)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-50 ${
                                isAiFullscreen
                                  ? 'px-3.5 py-2 text-sm'
                                  : 'px-2.5 py-1.5 text-[11px]'
                              }`}
                            >
                              {q.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      messages.map((msg, msgIndex) => {
                        if (
                          msg.role === 'assistant' &&
                          !msg.content &&
                          isLoading
                        ) {
                          return null;
                        }
                        return (
                          <div
                            key={msg.id}
                            className={`flex flex-col ${
                              msg.role === 'user' ? 'items-end' : 'items-start'
                            }`}
                          >
                            <div
                              dir={msg.role === 'user' ? 'auto' : undefined}
                              className={`max-w-[90%] rounded-2xl break-words ${
                                isAiFullscreen
                                  ? 'px-4 py-3 text-base leading-relaxed'
                                  : 'px-3 py-2 text-xs leading-relaxed'
                              } ${
                                msg.role === 'user'
                                  ? 'bg-[var(--accent)] text-white rounded-br-sm whitespace-pre-wrap'
                                  : 'bg-[var(--bg-secondary)] border border-[var(--border-color)] text-[var(--text-primary)] rounded-bl-sm'
                              }`}
                            >
                              {msg.role === 'assistant' ? (
                                <AiMarkdownContent
                                  content={msg.content}
                                  isFullscreen={isAiFullscreen}
                                />
                              ) : (
                                msg.content
                              )}
                            </div>
                            {msg.role === 'assistant' &&
                              msg.content.trim().length > 0 && (
                                <div className="mt-1 flex items-center gap-2.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleCopy(msg.id, msg.content)
                                    }
                                    className="inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] px-1 cursor-pointer"
                                    title="Copy reply"
                                  >
                                    {copiedId === msg.id ? (
                                      <>
                                        <Check className="w-3 h-3 text-emerald-500" />
                                        <span>Copied</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3 h-3" />
                                        <span>Copy</span>
                                      </>
                                    )}
                                  </button>
                                  {onInsertIntoNote && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleInsert(
                                          msg.id,
                                          msg.content,
                                          msgIndex
                                        )
                                      }
                                      className="inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)] hover:text-[var(--accent-strong)] px-1 cursor-pointer"
                                      title="Insert into note"
                                    >
                                      {insertedId === msg.id ? (
                                        <>
                                          <Check className="w-3 h-3 text-emerald-500" />
                                          <span>Inserted</span>
                                        </>
                                      ) : (
                                        <>
                                          <FilePlus2 className="w-3 h-3" />
                                          <span>Insert into note</span>
                                        </>
                                      )}
                                    </button>
                                  )}
                                </div>
                              )}
                          </div>
                        );
                      })
                    )}

                    {isLoading && (
                      <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] py-1">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-strong)]" />
                        <span>
                          {messages[messages.length - 1]?.role ===
                            'assistant' &&
                          messages[messages.length - 1]?.content
                            ? 'Streaming…'
                            : 'Thinking…'}
                        </span>
                      </div>
                    )}

                    {errorMsg && (
                      <div className="p-2.5 rounded-xl border border-red-500/30 bg-red-500/10 text-[11px] text-red-600 dark:text-red-400 space-y-1.5">
                        <p>{errorMsg}</p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {messages[messages.length - 1]?.role === 'user' && (
                            <button
                              type="button"
                              onClick={handleRetryLast}
                              disabled={isLoading}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/25 font-medium transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Retry</span>
                            </button>
                          )}
                          {!hasSavedKey && (
                            <button
                              type="button"
                              onClick={() => setShowSettings(true)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/25 font-medium transition-colors cursor-pointer"
                            >
                              <KeyRound className="w-3 h-3" />
                              <span>Add Gemini Key in Settings</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    <div ref={messagesEndRef} />
                  </div>
                </div>

                {/* Input Bar */}
                <div className="p-2.5 border-t border-[var(--border-color)] bg-[var(--bg-secondary)]/50 space-y-1.5">
                  {selectedExcerpt && (
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[11px] text-[var(--accent-strong)]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Quote className="w-3 h-3 shrink-0" />
                        <span className="truncate">{selectedExcerpt}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedExcerpt(null)}
                        className="p-0.5 hover:opacity-75 cursor-pointer shrink-0"
                        aria-label="Clear selected excerpt"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                  <div
                    className={`flex items-end gap-2 ${
                      isAiFullscreen ? 'max-w-3xl mx-auto w-full' : ''
                    }`}
                  >
                    <textarea
                      ref={inputRef}
                      rows={1}
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSend();
                        }
                      }}
                      placeholder="Ask about this topic, quiz yourself, or clarify…"
                      className={`flex-1 resize-none bg-[var(--bg-primary)] border border-[var(--border-color)] focus:border-[var(--accent)] rounded-xl text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/60 outline-none max-h-28 ${
                        isAiFullscreen
                          ? 'px-3.5 py-2.5 text-sm'
                          : 'px-3 py-2 text-xs'
                      }`}
                    />
                    {isLoading ? (
                      <button
                        type="button"
                        onClick={handleStopStreaming}
                        className="p-2 rounded-xl bg-red-500/15 text-red-600 dark:text-red-400 hover:bg-red-500/25 transition-colors cursor-pointer shrink-0"
                        title="Stop generating"
                        aria-label="Stop generating"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleSend()}
                        disabled={!input.trim()}
                        className="p-2 rounded-xl bg-[var(--accent)] text-white hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer shrink-0"
                        title="Send"
                        aria-label="Send message"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* Bottom-Left Floating Robot Helper Button */}
        <button
          type="button"
          onClick={() => setIsOpen((o) => !o)}
          className={`absolute ${bottomOffsetClass} left-4 sm:left-6 z-50 inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-full border transition-all cursor-pointer shadow-lg no-print ${
            isOpen
              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
              : 'border-[var(--border-color)] folio-modal-surface text-[var(--text-primary)] hover:border-[var(--accent)]/60 hover:bg-[var(--bg-secondary)]'
          }`}
          title="Ask Folio AI about this note"
          aria-label="Toggle Folio AI Robot Helper"
          aria-expanded={isOpen}
        >
          <Bot className="w-4 h-4" />
          <span className="text-xs font-medium hidden sm:inline">AI Helper</span>
        </button>
      </>
    );
  }
);
RobotHelper.displayName = 'RobotHelper';

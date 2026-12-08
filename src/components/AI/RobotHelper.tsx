import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  Download,
  HardDrive,
  KeyRound,
  Loader2,
  Send,
  Settings,
  Sparkles,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  AiError,
  type AiMessage,
  type AiMode,
  askNoteAi,
  getAiMode,
  getStoredGeminiApiKey,
  setAiMode,
  setStoredGeminiApiKey,
} from '../../services/aiService';
import {
  clearOfflineModelCache,
  downloadAndInitOfflineModel,
  isOfflineModelDownloaded,
  type OfflineDownloadProgress,
} from '../../services/offlineAiService';

interface RobotHelperProps {
  noteId: string;
  noteTitle: string;
  noteTopic?: string;
  noteContent: string;
  isFullscreen: boolean;
}

const QUICK_PROMPTS = [
  'Explain this topic',
  'Summarize this note',
  'What are the key points?',
  'Give me simple examples',
];

function createMessageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const RobotHelper: React.FC<RobotHelperProps> = ({
  noteId,
  noteTitle,
  noteTopic,
  noteContent,
  isFullscreen,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [mode, setModeState] = useState<AiMode>(() => getAiMode());
  const [offlineReady, setOfflineReady] = useState(() =>
    isOfflineModelDownloaded()
  );
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] =
    useState<OfflineDownloadProgress | null>(null);

  const [apiKeyInput, setApiKeyInput] = useState(() => getStoredGeminiApiKey());
  const [hasSavedKey, setHasSavedKey] = useState(() =>
    Boolean(getStoredGeminiApiKey())
  );
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [chatsByNote, setChatsByNote] = useState<Record<string, AiMessage[]>>(
    {}
  );

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const messages = chatsByNote[noteId] ?? [];

  useEffect(() => {
    if (isOpen && !showSettings) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, isLoading, isOpen, showSettings]);

  useEffect(() => {
    if (isOpen && !showSettings && (mode === 'online' || offlineReady)) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 80);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, showSettings, mode, offlineReady]);

  const handleSwitchMode = (nextMode: AiMode) => {
    setModeState(nextMode);
    setAiMode(nextMode);
    setErrorMsg(null);
  };

  const handleDownloadOfflineModel = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    setErrorMsg(null);
    setDownloadProgress({ percent: 0, loadedBytes: 0, totalBytes: 0 });

    try {
      await downloadAndInitOfflineModel((progress) => {
        setDownloadProgress(progress);
      });
      setOfflineReady(true);
      handleSwitchMode('offline');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to download offline AI model.'
      );
    } finally {
      setIsDownloading(false);
    }
  };

  const handleRemoveOfflineModel = async () => {
    await clearOfflineModelCache();
    setOfflineReady(false);
    setDownloadProgress(null);
  };

  const handleSend = async (overridePrompt?: string) => {
    const promptText = (overridePrompt ?? input).trim();
    if (!promptText || isLoading) return;

    if (mode === 'offline' && !offlineReady && !isDownloading) {
      await handleDownloadOfflineModel();
      if (!isOfflineModelDownloaded()) return;
    }

    const userMsg: AiMessage = {
      id: createMessageId(),
      role: 'user',
      content: promptText,
      timestamp: Date.now(),
    };

    const previousMessages = chatsByNote[noteId] ?? [];
    setChatsByNote((prev) => ({
      ...prev,
      [noteId]: [...previousMessages, userMsg],
    }));
    if (!overridePrompt) {
      setInput('');
    }
    setErrorMsg(null);
    setIsLoading(true);

    try {
      const reply = await askNoteAi({
        prompt: promptText,
        messages: previousMessages,
        mode,
        noteContext: {
          title: noteTitle,
          topic: noteTopic,
          content: noteContent,
        },
        onOfflineProgress: (p) => setDownloadProgress(p),
      });

      if (mode === 'offline') {
        setOfflineReady(true);
      }

      const assistantMsg: AiMessage = {
        id: createMessageId(),
        role: 'assistant',
        content: reply,
        timestamp: Date.now(),
      };

      setChatsByNote((prev) => ({
        ...prev,
        [noteId]: [...(prev[noteId] ?? []), assistantMsg],
      }));
    } catch (err) {
      if (err instanceof AiError && err.code === 'MISSING_API_KEY') {
        setShowSettings(true);
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Failed to get a response.'
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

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

  const handleClearChat = () => {
    setChatsByNote((prev) => {
      const next = { ...prev };
      delete next[noteId];
      return next;
    });
    setErrorMsg(null);
  };

  const bottomOffsetClass = isFullscreen
    ? 'bottom-[max(1.5rem,env(safe-area-inset-bottom))]'
    : 'bottom-[max(2.75rem,calc(env(safe-area-inset-bottom)+2.25rem))]';

  const panelBottomClass = isFullscreen
    ? 'bottom-[max(5rem,calc(env(safe-area-inset-bottom)+3.75rem))]'
    : 'bottom-[max(6.25rem,calc(env(safe-area-inset-bottom)+5.5rem))]';

  const needsInitialDownload = mode === 'offline' && !offlineReady;

  return (
    <>
      {/* AI Helper Chat Panel */}
      {isOpen && (
        <div
          className={`fixed sm:absolute inset-x-3 sm:inset-x-auto sm:left-6 ${panelBottomClass} sm:w-[380px] max-h-[min(70dvh,540px)] z-50 flex flex-col rounded-2xl border border-[var(--border-color)] folio-modal-surface shadow-2xl overflow-hidden`}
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
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[9px] font-medium ${
                      mode === 'offline'
                        ? offlineReady
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                        : 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                    }`}
                  >
                    {mode === 'offline'
                      ? offlineReady
                        ? 'Offline Ready'
                        : 'Setup'
                      : 'Online Free'}
                  </span>
                </div>
                <p className="text-[10px] text-[var(--text-muted)] truncate">
                  {noteTitle.trim() || 'Untitled Note'}
                  {noteTopic ? ` · ${noteTopic}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() =>
                  handleSwitchMode(mode === 'offline' ? 'online' : 'offline')
                }
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer"
                title={
                  mode === 'offline'
                    ? 'Switch to Online Free AI'
                    : 'Switch to Offline On-Device AI'
                }
                aria-label="Toggle Offline / Online AI Mode"
              >
                {mode === 'offline' ? (
                  <WifiOff className="w-3.5 h-3.5" />
                ) : (
                  <Wifi className="w-3.5 h-3.5" />
                )}
              </button>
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
              {/* Offline Cache Management */}
              <div className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-color)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5">
                    <HardDrive className="w-3.5 h-3.5 text-[var(--accent-strong)]" />
                    Offline AI Model (One-Time Download)
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {offlineReady ? 'Cached' : 'Not downloaded'}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                  Downloads SmolLM2-360M (~220 MB) once into your browser cache
                  so Folio AI works completely offline.
                </p>
                {offlineReady ? (
                  <button
                    type="button"
                    onClick={() => void handleRemoveOfflineModel()}
                    className="px-2.5 py-1.5 rounded-lg border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-[11px] transition-colors cursor-pointer"
                  >
                    Remove Cached Model
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleDownloadOfflineModel()}
                    disabled={isDownloading}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white text-[11px] font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {isDownloading ? 'Downloading…' : 'Download Offline Model'}
                    </span>
                  </button>
                )}
              </div>

              {/* Optional Gemini Key for Online Mode */}
              <form onSubmit={handleSaveApiKey} className="space-y-2.5">
                <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-color)]">
                  <KeyRound className="w-4 h-4 text-[var(--accent-strong)] shrink-0 mt-0.5" />
                  <div className="space-y-1 text-[var(--text-secondary)] leading-relaxed">
                    <p className="font-medium text-[var(--text-primary)]">
                      Online Mode (Optional Gemini Key)
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Online mode works free with no key. Optionally paste a
                      personal Gemini API key to use Gemini when online.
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
                      Remove local key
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
          ) : needsInitialDownload ? (
            /* One-Time Offline Model Download Gate */
            <div className="p-4 space-y-3.5 text-xs">
              <div className="p-3.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)]/80 space-y-2.5">
                <div className="flex items-center gap-2 text-[var(--text-primary)] font-semibold">
                  <HardDrive className="w-4 h-4 text-[var(--accent-strong)] shrink-0" />
                  <span>One-Time Offline AI Download</span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                  Download the compact on-device AI model (~220 MB) once. After
                  this, it stays saved in your browser and works{' '}
                  <strong className="text-[var(--text-secondary)]">
                    completely offline
                  </strong>{' '}
                  with no API key.
                </p>

                {isDownloading ? (
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-strong)]" />
                        Downloading &amp; caching…
                      </span>
                      <span className="font-mono">
                        {downloadProgress?.percent ?? 0}%
                        {downloadProgress && downloadProgress.totalBytes > 0
                          ? ` (${formatBytes(downloadProgress.loadedBytes)} / ${formatBytes(downloadProgress.totalBytes)})`
                          : ''}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-[var(--bg-tertiary)] overflow-hidden">
                      <div
                        className="h-full bg-[var(--accent)] transition-all duration-300"
                        style={{ width: `${downloadProgress?.percent ?? 0}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleDownloadOfflineModel()}
                      className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--accent)] text-white font-medium hover:opacity-90 transition-opacity cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download Once (~220 MB)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchMode('online')}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer text-[11px]"
                    >
                      <Wifi className="w-3.5 h-3.5" />
                      <span>Use Online Free AI Instead (No Download)</span>
                    </button>
                  </div>
                )}
              </div>

              {errorMsg && (
                <div className="p-2.5 rounded-xl border border-red-500/30 bg-red-500/10 text-[11px] text-red-600 dark:text-red-400">
                  {errorMsg}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Messages Body */}
              <div className="flex-1 overflow-y-auto overscroll-y-contain p-3.5 space-y-3 min-h-[180px]">
                {messages.length === 0 ? (
                  <div className="space-y-3 py-2">
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      Ask me anything about{' '}
                      <strong className="text-[var(--text-primary)]">
                        {noteTitle.trim() || 'this note'}
                      </strong>{' '}
                      or its topic. I can explain concepts, summarize, or
                      clarify parts of the text.
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_PROMPTS.map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => void handleSend(q)}
                          disabled={isLoading}
                          className="px-2.5 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)]/80 hover:border-[var(--accent)]/50 hover:bg-[var(--accent-soft)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        msg.role === 'user' ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        className={`max-w-[90%] rounded-2xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                          msg.role === 'user'
                            ? 'bg-[var(--accent)] text-white rounded-br-sm'
                            : 'bg-[var(--bg-secondary)] border border-[var(--border-color)] text-[var(--text-primary)] rounded-bl-sm'
                        }`}
                      >
                        {msg.content}
                      </div>
                      {msg.role === 'assistant' && (
                        <button
                          type="button"
                          onClick={() => void handleCopy(msg.id, msg.content)}
                          className="mt-1 inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] px-1 cursor-pointer"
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
                      )}
                    </div>
                  ))
                )}

                {isLoading && (
                  <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] py-1">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-strong)]" />
                    <span>
                      {mode === 'offline'
                        ? 'Thinking locally…'
                        : 'Thinking…'}
                    </span>
                  </div>
                )}

                {errorMsg && (
                  <div className="p-2.5 rounded-xl border border-red-500/30 bg-red-500/10 text-[11px] text-red-600 dark:text-red-400">
                    {errorMsg}
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Input Bar */}
              <div className="p-2.5 border-t border-[var(--border-color)] bg-[var(--bg-secondary)]/50 flex items-end gap-2">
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
                  placeholder="Ask about this topic or text…"
                  className="flex-1 resize-none bg-[var(--bg-primary)] border border-[var(--border-color)] focus:border-[var(--accent)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/60 outline-none max-h-24"
                />
                <button
                  type="button"
                  onClick={() => void handleSend()}
                  disabled={!input.trim() || isLoading}
                  className="p-2 rounded-xl bg-[var(--accent)] text-white hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer shrink-0"
                  title="Send"
                  aria-label="Send message"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Bottom-Left Floating Robot Helper Button */}
      <button
        type="button"
        onClick={() => setIsOpen((o) => !o)}
        className={`absolute ${bottomOffsetClass} left-4 sm:left-6 z-50 inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-full border transition-all cursor-pointer shadow-lg ${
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
};

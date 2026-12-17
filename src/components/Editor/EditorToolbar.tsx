import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  Code,
  CodeSquare,
  Copy,
  Download,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  ListTodo,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Printer,
  Quote,
  Redo2,
  Sigma,
  Strikethrough,
  Table as TableIcon,
  Underline as UnderlineIcon,
  Undo2,
  Wand2,
} from 'lucide-react';

interface EditorToolbarProps {
  editor: Editor | null;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onInsertImageFile: (file: File) => void;
  onRenderMarkdown: () => boolean;
  onExportMarkdown: () => void;
  onExportPdf: () => void;
  onCopyMarkdown: () => void;
  highlightColons: boolean;
  highlightQuotes: boolean;
  onToggleHighlightColons?: () => void;
  onToggleHighlightQuotes?: () => void;
  onOpenLinkDialog: () => void;
  onOpenInlineMathDialog: () => void;
  onOpenBlockMathDialog: () => void;
}

const TEXT_COLORS = [
  { label: 'Default', value: '' },
  { label: 'Rose', value: '#f56977' },
  { label: 'Amber', value: '#875314' },
  { label: 'Blue', value: '#1e40af' },
  { label: 'Emerald', value: '#166534' },
  { label: 'Plum', value: '#6b21a8' },
];

const FONT_FAMILIES = [
  { label: 'Editorial Serif', value: 'Newsreader, Lora, Georgia, serif' },
  { label: 'Clean Sans', value: 'Inter, system-ui, sans-serif' },
  { label: 'Monospace', value: '"JetBrains Mono", monospace' },
  { label: 'Urdu Nastaliq', value: '"Jameel Noori Nastaleeq", "Noto Nastaliq Urdu", serif' },
];

export const EditorToolbar: React.FC<EditorToolbarProps> = ({
  editor,
  isFullscreen,
  onToggleFullscreen,
  onInsertImageFile,
  onRenderMarkdown,
  onExportMarkdown,
  onExportPdf,
  onCopyMarkdown,
  highlightColons,
  highlightQuotes,
  onToggleHighlightColons,
  onToggleHighlightQuotes,
  onOpenLinkDialog,
  onOpenInlineMathDialog,
  onOpenBlockMathDialog,
}) => {
  const [moreOpen, setMoreOpen] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);
  const [renderedMd, setRenderedMd] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!moreOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [moreOpen]);

  if (!editor) return null;

  const btnBase =
    'p-2 md:p-1.5 shrink-0 rounded-md transition-colors flex items-center justify-center text-sm cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed';
  const btnIdle =
    'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]';
  const btnActive = 'bg-[var(--accent-soft)] text-[var(--accent-strong)] font-medium';

  const handleCopyMd = () => {
    onCopyMarkdown();
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 1800);
  };

  const handleRenderMd = () => {
    const didRender = onRenderMarkdown();
    if (didRender) {
      setRenderedMd(true);
      setTimeout(() => setRenderedMd(false), 1800);
    }
  };

  const inTable = editor.isActive('table');

  return (
    <div className="relative z-20 border-b border-[var(--border-color)] bg-[var(--bg-secondary)]/75 backdrop-blur-md no-print">
      <div className="flex items-center gap-1 px-2 sm:px-3 py-1">
        <div className="flex-1 min-w-0 flex flex-nowrap md:flex-wrap items-center gap-0.5 overflow-x-auto no-scrollbar md:overflow-visible">
        {/* History */}
        <button
          type="button"
          onClick={() => editor.chain().focus().undo().run()}
          disabled={!editor.can().undo()}
          className={`${btnBase} ${btnIdle}`}
          title="Undo (Ctrl+Z)"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().redo().run()}
          disabled={!editor.can().redo()}
          className={`${btnBase} ${btnIdle}`}
          title="Redo (Ctrl+Y)"
        >
          <Redo2 className="w-4 h-4" />
        </button>

        <div className="w-px h-4 bg-[var(--border-color)] mx-1" />

        {/* Headings */}
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          className={`${btnBase} ${editor.isActive('heading', { level: 1 }) ? btnActive : btnIdle}`}
          title="Heading 1"
        >
          <Heading1 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          className={`${btnBase} ${editor.isActive('heading', { level: 2 }) ? btnActive : btnIdle}`}
          title="Heading 2"
        >
          <Heading2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          className={`${btnBase} ${editor.isActive('heading', { level: 3 }) ? btnActive : btnIdle}`}
          title="Heading 3"
        >
          <Heading3 className="w-4 h-4" />
        </button>

        <div className="w-px h-4 bg-[var(--border-color)] mx-1" />

        {/* Inline Marks */}
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBold().run()}
          className={`${btnBase} ${editor.isActive('bold') ? btnActive : btnIdle}`}
          title="Bold (Ctrl+B)"
        >
          <Bold className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleItalic().run()}
          className={`${btnBase} ${editor.isActive('italic') ? btnActive : btnIdle}`}
          title="Italic (Ctrl+I)"
        >
          <Italic className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleUnderline().run()}
          className={`${btnBase} ${editor.isActive('underline') ? btnActive : btnIdle}`}
          title="Underline (Ctrl+U)"
        >
          <UnderlineIcon className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleStrike().run()}
          className={`${btnBase} ${editor.isActive('strike') ? btnActive : btnIdle}`}
          title="Strikethrough"
        >
          <Strikethrough className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleCode().run()}
          className={`${btnBase} ${editor.isActive('code') ? btnActive : btnIdle}`}
          title="Inline Code"
        >
          <Code className="w-4 h-4" />
        </button>

        <div className="w-px h-4 bg-[var(--border-color)] mx-1" />

        {/* Lists & Quote */}
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          className={`${btnBase} ${editor.isActive('bulletList') ? btnActive : btnIdle}`}
          title="Bullet List"
        >
          <List className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          className={`${btnBase} ${editor.isActive('orderedList') ? btnActive : btnIdle}`}
          title="Ordered List"
        >
          <ListOrdered className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleTaskList().run()}
          className={`${btnBase} ${editor.isActive('taskList') ? btnActive : btnIdle}`}
          title="Task Checklist"
        >
          <ListTodo className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
          className={`${btnBase} ${editor.isActive('blockquote') ? btnActive : btnIdle}`}
          title="Blockquote"
        >
          <Quote className="w-4 h-4" />
        </button>

        <div className="w-px h-4 bg-[var(--border-color)] mx-1" />

        {/* Link, Image, Table & Math */}
        <button
          type="button"
          onClick={onOpenLinkDialog}
          className={`${btnBase} ${editor.isActive('link') ? btnActive : btnIdle}`}
          title="Insert Link"
        >
          <LinkIcon className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className={`${btnBase} ${btnIdle}`}
          title="Insert Image"
        >
          <ImageIcon className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() =>
            editor
              .chain()
              .focus()
              .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
              .run()
          }
          className={`${btnBase} ${inTable ? btnActive : btnIdle}`}
          title="Insert 3×3 Table"
        >
          <TableIcon className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onOpenInlineMathDialog}
          className={`${btnBase} ${btnIdle}`}
          title="Insert Inline Math ($...$)"
        >
          <Sigma className="w-4 h-4" />
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onInsertImageFile(file);
            e.target.value = '';
          }}
        />

        {/* Right side: Render, More & Fullscreen */}
        </div>
        <div className="shrink-0 flex items-center gap-0.5 pl-1 border-l border-[var(--border-color)] md:border-l-0">
          <button
            type="button"
            onClick={handleRenderMd}
            className={`${btnBase} px-2 gap-1 text-xs font-medium ${
              renderedMd
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : btnIdle
            }`}
            title="Render Markdown (selected text or unrendered blocks)"
          >
            {renderedMd ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <Wand2 className="w-3.5 h-3.5" />
            )}
            <span>{renderedMd ? 'Rendered' : 'Render'}</span>
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              className={`${btnBase} ${moreOpen ? btnActive : btnIdle}`}
              title="More Formatting & Tools"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {moreOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setMoreOpen(false)}
                />
                <div className="absolute right-0 mt-1.5 w-64 max-h-[70dvh] overflow-y-auto z-40 rounded-xl border border-[var(--border-color)] folio-modal-surface p-3 space-y-3 text-xs">
                  {/* Text Alignment */}
                  <div>
                    <div className="text-[var(--text-muted)] font-medium mb-1.5">Alignment</div>
                    <div className="grid grid-cols-4 gap-1">
                      {(
                        [
                          ['left', AlignLeft],
                          ['center', AlignCenter],
                          ['right', AlignRight],
                          ['justify', AlignJustify],
                        ] as const
                      ).map(([align, Icon]) => (
                        <button
                          key={align}
                          type="button"
                          onClick={() => {
                            editor.chain().focus().setTextAlign(align).run();
                          }}
                          className={`${btnBase} py-1.5 ${
                            editor.isActive({ textAlign: align }) ? btnActive : btnIdle
                          }`}
                          title={`Align ${align}`}
                        >
                          <Icon className="w-4 h-4" />
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Text Color */}
                  <div>
                    <div className="text-[var(--text-muted)] font-medium mb-1.5">Text Color</div>
                    <div className="flex items-center gap-1.5">
                      {TEXT_COLORS.map((c) => (
                        <button
                          key={c.label}
                          type="button"
                          onClick={() => {
                            if (!c.value) {
                              editor.chain().focus().unsetColor().run();
                            } else {
                              editor.chain().focus().setColor(c.value).run();
                            }
                          }}
                          className="w-5 h-5 rounded-full border border-[var(--border-color)] cursor-pointer transition-transform hover:scale-110"
                          style={{
                            backgroundColor: c.value || 'var(--text-primary)',
                          }}
                          title={c.label}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Font Family */}
                  <div>
                    <div className="text-[var(--text-muted)] font-medium mb-1.5">Font Family</div>
                    <div className="flex flex-col gap-1">
                      {FONT_FAMILIES.map((f) => (
                        <button
                          key={f.label}
                          type="button"
                          onClick={() => {
                            editor.chain().focus().setFontFamily(f.value).run();
                            setMoreOpen(false);
                          }}
                          className={`text-left px-2 py-1 rounded-md transition-colors cursor-pointer ${
                            editor.isActive('textStyle', { fontFamily: f.value })
                              ? btnActive
                              : btnIdle
                          }`}
                          style={{ fontFamily: f.value }}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Blocks & Math */}
                  <div className="border-t border-[var(--border-color)] pt-2 space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        editor.chain().focus().toggleCodeBlock().run();
                        setMoreOpen(false);
                      }}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md ${
                        editor.isActive('codeBlock') ? btnActive : btnIdle
                      }`}
                    >
                      <CodeSquare className="w-3.5 h-3.5" />
                      Code Block
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        onOpenBlockMathDialog();
                      }}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md ${btnIdle}`}
                    >
                      <Sigma className="w-3.5 h-3.5" />
                      Insert Block Equation ($$)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        editor
                          .chain()
                          .focus()
                          .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                          .run();
                        setMoreOpen(false);
                      }}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md ${btnIdle}`}
                    >
                      <TableIcon className="w-3.5 h-3.5" />
                      Insert 3×3 Table
                    </button>
                  </div>

                  {/* Markdown */}
                  <div className="border-t border-[var(--border-color)] pt-2 space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        handleRenderMd();
                        setMoreOpen(false);
                      }}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md ${btnIdle}`}
                    >
                      {renderedMd ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Wand2 className="w-3.5 h-3.5" />
                      )}
                      {renderedMd ? 'Rendered Markdown!' : 'Render Markdown'}
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyMd}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md ${btnIdle}`}
                    >
                      {copiedMd ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedMd ? 'Copied Markdown!' : 'Copy as Markdown'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onExportMarkdown();
                        setMoreOpen(false);
                      }}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md ${btnIdle}`}
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export .md File
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onExportPdf();
                        setMoreOpen(false);
                      }}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md ${btnIdle}`}
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Export / Print PDF
                    </button>
                  </div>

                  {(onToggleHighlightColons || onToggleHighlightQuotes) && (
                    <div className="border-t border-[var(--border-color)] pt-2 space-y-1">
                      <div className="px-2 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Smart Highlights
                      </div>
                      {onToggleHighlightColons && (
                        <button
                          type="button"
                          onClick={onToggleHighlightColons}
                          className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md ${btnIdle}`}
                        >
                          <span>Colon labels (Note:)</span>
                          <span
                            className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                              highlightColons
                                ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                                : 'border-[var(--border-color)]'
                            }`}
                          >
                            {highlightColons && <Check className="w-2.5 h-2.5" />}
                          </span>
                        </button>
                      )}
                      {onToggleHighlightQuotes && (
                        <button
                          type="button"
                          onClick={onToggleHighlightQuotes}
                          className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md ${btnIdle}`}
                        >
                          <span>Inline quotes (&ldquo;...&rdquo;)</span>
                          <span
                            className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                              highlightQuotes
                                ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                                : 'border-[var(--border-color)]'
                            }`}
                          >
                            {highlightQuotes && <Check className="w-2.5 h-2.5" />}
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleFullscreen}
            className={`${btnBase} ${isFullscreen ? btnActive : btnIdle}`}
            title={isFullscreen ? 'Exit Fullscreen (Esc)' : 'Distraction-free Fullscreen'}
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      {/* Contextual Table Bar */}
      {inTable && (
        <div className="flex flex-nowrap md:flex-wrap items-center gap-1 px-3 py-1.5 border-t border-[var(--border-color)] bg-[var(--bg-tertiary)]/55 text-[11px] overflow-x-auto no-scrollbar">
          <span className="font-medium text-[var(--text-muted)] mr-1 shrink-0">Table:</span>
          <button
            type="button"
            onClick={() => editor.chain().focus().addRowAfter().run()}
            className="px-2 py-1 md:py-0.5 shrink-0 rounded bg-[var(--bg-primary)]/80 hover:bg-[var(--bg-primary)] text-[var(--text-primary)] cursor-pointer"
          >
            + Row
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().deleteRow().run()}
            className="px-2 py-1 md:py-0.5 shrink-0 rounded bg-[var(--bg-primary)]/80 hover:bg-[var(--bg-primary)] text-[var(--text-primary)] cursor-pointer"
          >
            - Row
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().addColumnAfter().run()}
            className="px-2 py-1 md:py-0.5 shrink-0 rounded bg-[var(--bg-primary)]/80 hover:bg-[var(--bg-primary)] text-[var(--text-primary)] cursor-pointer"
          >
            + Col
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().deleteColumn().run()}
            className="px-2 py-1 md:py-0.5 shrink-0 rounded bg-[var(--bg-primary)]/80 hover:bg-[var(--bg-primary)] text-[var(--text-primary)] cursor-pointer"
          >
            - Col
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleHeaderRow().run()}
            className="px-2 py-1 md:py-0.5 shrink-0 rounded bg-[var(--bg-primary)]/80 hover:bg-[var(--bg-primary)] text-[var(--text-primary)] cursor-pointer"
          >
            Header Row
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().deleteTable().run()}
            className="ml-auto px-2 py-1 md:py-0.5 shrink-0 rounded text-red-600 dark:text-red-400 hover:bg-red-500/10 font-medium cursor-pointer"
          >
            Delete Table
          </button>
        </div>
      )}
    </div>
  );
};

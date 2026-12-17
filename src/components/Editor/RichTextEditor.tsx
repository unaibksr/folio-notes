import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import { TextStyle, Color, FontFamily } from '@tiptap/extension-text-style';
import TextAlign from '@tiptap/extension-text-align';
import {
  Table,
  TableRow,
  TableCell,
  TableHeader,
} from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { common, createLowlight } from 'lowlight';
import { ResizableImage } from '../../editor/extensions/ResizableImage';
import Placeholder from '@tiptap/extension-placeholder';
import {
  ArrowLeft,
  Bold,
  Code,
  Heading2,
  Italic,
  Link as LinkIcon,
  Loader2,
  Sparkles,
  Strikethrough,
  Underline as UnderlineIcon,
  Wand2,
} from 'lucide-react';
import type { Note } from '../../types/note';
import { SmartDecorations } from '../../editor/extensions/SmartDecorations';
import {
  MathBlock,
  MathInline,
  type MathEditDetail,
} from '../../editor/extensions/MathExtension';
import { processAndUploadNoteImage } from '../../services/imageService';
import {
  aiMarkdownToHtml,
  cleanPastedHtml,
  cleanPastedText,
  groupMarkdownParagraphs,
  hasRichHtmlFormatting,
  htmlToMarkdown,
  looksLikeMarkdown,
  markdownToHtml,
  sanitizeLinkUrl,
  unwrapSingleParagraphHtml,
  type PlainParagraphNode,
} from '../../utils/markdown';
import { EditorToolbar } from './EditorToolbar';
import { MathLinkDialog, type DialogMode } from './MathLinkDialog';
import { SlashCommandMenu, type SlashMenuState } from './SlashCommandMenu';

const lowlight = createLowlight(common);

export interface RichTextEditorHandle {
  insertMarkdown: (markdown: string) => void;
  flushPendingContent: () => void;
}

interface RichTextEditorProps {
  note: Note;
  isFullscreen: boolean;
  readOnly?: boolean;
  highlightColons?: boolean;
  highlightQuotes?: boolean;
  onToggleHighlightColons?: () => void;
  onToggleHighlightQuotes?: () => void;
  onToggleFullscreen: () => void;
  onChangeContent: (html: string, plainText: string) => void;
  onBlurFlush?: () => void;
  onAskAiSelection?: (selectedText: string) => void;
}

function isEmptyParagraph(node: {
  type: { name: string };
  textContent: string;
  forEach: (cb: (child: { type: { name: string } }) => void) => void;
}): boolean {
  if (node.type.name !== 'paragraph') return false;
  if (node.textContent.replace(/\u00a0/g, '').trim() !== '') return false;
  let onlyWhitespaceOrBreaks = true;
  node.forEach((child) => {
    if (child.type.name !== 'text' && child.type.name !== 'hardBreak') {
      onlyWhitespaceOrBreaks = false;
    }
  });
  return onlyWhitespaceOrBreaks;
}

function removeEmptyParagraphs(ed: Editor | null) {
  if (!ed) return;
  const { state, view } = ed;
  const { doc } = state;
  if (doc.childCount <= 1) return;

  const ranges: Array<{ from: number; to: number }> = [];
  doc.descendants((node, pos, parent) => {
    if (!parent) return;
    if (isEmptyParagraph(node) && parent.childCount > 1) {
      ranges.push({ from: pos, to: pos + node.nodeSize });
      return false;
    }
    if (
      node.type.name === 'paragraph' &&
      node.lastChild?.type.name === 'hardBreak' &&
      node.childCount > 1
    ) {
      const endOfLastChild = pos + node.nodeSize - 1;
      const startOfLastChild = endOfLastChild - node.lastChild.nodeSize;
      ranges.push({ from: startOfLastChild, to: endOfLastChild });
    }
  });

  if (ranges.length === 0) return;

  ranges.sort((a, b) => b.from - a.from);
  let tr = state.tr;
  for (const r of ranges) {
    tr = tr.delete(r.from, r.to);
  }
  view.dispatch(tr);
}

function isPlainTextParagraph(node: {
  type: { name: string };
  forEach: (
    cb: (child: {
      isText: boolean;
      type: { name: string };
      marks: readonly unknown[];
    }) => void
  ) => void;
}): boolean {
  if (node.type.name !== 'paragraph') return false;
  let plain = true;
  node.forEach((child) => {
    if (child.isText) {
      if (child.marks.length > 0) plain = false;
    } else if (child.type.name !== 'hardBreak') {
      plain = false;
    }
  });
  return plain;
}

function extractPlainParagraphText(node: {
  forEach: (
    cb: (child: {
      isText: boolean;
      text?: string;
      type: { name: string };
    }) => void
  ) => void;
}): string {
  let text = '';
  node.forEach((child) => {
    if (child.isText && child.text) {
      text += child.text;
    } else if (child.type.name === 'hardBreak') {
      text += '\n';
    }
  });
  return text;
}

function computeSlashState(ed: Editor, editable: boolean): SlashMenuState | null {
  if (!editable) return null;
  const { selection } = ed.state;
  if (!selection.empty) return null;
  const { $from } = selection;
  if ($from.parent.type.name !== 'paragraph') return null;

  const textBefore = $from.parent.textBetween(
    0,
    $from.parentOffset,
    undefined,
    '\ufffc'
  );
  const match = textBefore.match(/^(?:\s*)\/([a-zA-Z0-9-]{0,18})$/);
  if (!match) return null;

  const query = match[1] || '';
  const slashLen = query.length + 1;
  const rangeTo = selection.from;
  const rangeFrom = rangeTo - slashLen;

  try {
    const coords = ed.view.coordsAtPos(rangeFrom);
    const menuWidth = 264;
    const menuHeight = 290;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
    const left = Math.max(12, Math.min(coords.left, vw - menuWidth - 12));
    const top =
      coords.bottom + menuHeight + 16 > vh
        ? Math.max(12, coords.top - menuHeight - 8)
        : coords.bottom + 6;
    return {
      open: true,
      query,
      rangeFrom,
      rangeTo,
      top,
      left,
    };
  } catch {
    return null;
  }
}

export const RichTextEditor = forwardRef<
  RichTextEditorHandle,
  RichTextEditorProps
>(
  (
    {
      note,
      isFullscreen,
      readOnly = false,
      highlightColons = true,
      highlightQuotes = true,
      onToggleHighlightColons,
      onToggleHighlightQuotes,
      onToggleFullscreen,
      onChangeContent,
      onBlurFlush,
      onAskAiSelection,
    },
    ref
  ) => {
    const activeNoteIdRef = useRef(note.id);
    const lastEmittedHtmlRef = useRef(note.content);
    const lastAppliedRawContentRef = useRef(note.content);
    const lastLocalEditTimeRef = useRef(0);
    const emitTimerRef = useRef<number | null>(null);
    const dirtyEditorRef = useRef(false);
    const onChangeRef = useRef(onChangeContent);
    const onBlurFlushRef = useRef(onBlurFlush);
    const editorRef = useRef<Editor | null>(null);
    const wrapperRef = useRef<HTMLDivElement>(null);

    const [dialogMode, setDialogMode] = useState<DialogMode | null>(null);
    const [slashMenu, setSlashMenu] = useState<SlashMenuState | null>(null);
    const [isUploadingImage, setIsUploadingImage] = useState(false);
    const [readOnlySelection, setReadOnlySelection] = useState<{
      text: string;
      top: number;
      left: number;
    } | null>(null);

    useEffect(() => {
      onChangeRef.current = onChangeContent;
    }, [onChangeContent]);

    useEffect(() => {
      onBlurFlushRef.current = onBlurFlush;
    }, [onBlurFlush]);

    const flushEditorUpdateNow = useCallback((ed: Editor | null) => {
      if (emitTimerRef.current !== null) {
        window.clearTimeout(emitTimerRef.current);
        emitTimerRef.current = null;
      }
      if (!ed || !dirtyEditorRef.current) return;
      dirtyEditorRef.current = false;
      const html = ed.getHTML();
      const plain = ed.getText();
      lastEmittedHtmlRef.current = html;
      lastAppliedRawContentRef.current = html;
      onChangeRef.current(html, plain);
    }, []);

    const handleUploadImageAndInsert = useCallback(
      async (file: File, insertPos?: number) => {
        const ed = editorRef.current;
        if (!ed) return;
        setIsUploadingImage(true);
        try {
          const src = await processAndUploadNoteImage(
            file,
            activeNoteIdRef.current
          );
          if (insertPos !== undefined) {
            const { schema } = ed.view.state;
            const node = schema.nodes.image?.create({ src });
            if (node) {
              const safePos = Math.min(
                insertPos,
                ed.view.state.doc.content.size
              );
              ed.view.dispatch(ed.view.state.tr.insert(safePos, node));
            }
          } else {
            ed.chain().focus().setImage({ src }).run();
          }
        } finally {
          setIsUploadingImage(false);
        }
      },
      []
    );

    const editor = useEditor({
      editable: !readOnly,
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3, 4, 5, 6] },
          codeBlock: false,
          link: {
            openOnClick: false,
            HTMLAttributes: {
              rel: 'noopener noreferrer',
              target: '_blank',
            },
          },
        }),
        CodeBlockLowlight.configure({
          lowlight,
        }),
        TaskList,
        TaskItem.configure({
          nested: true,
        }),
        TextStyle,
        Color,
        FontFamily,
        TextAlign.configure({
          types: ['heading', 'paragraph'],
        }),
        Table.configure({
          resizable: true,
        }),
        TableRow,
        TableHeader,
        TableCell,
        ResizableImage.configure({
          inline: false,
          allowBase64: true,
        }),
        Placeholder.configure({
          placeholder:
            'Type / for blocks, paste Markdown or $LaTeX$, drop images, or write in Urdu/RTL…',
        }),
        MathInline,
        MathBlock,
        SmartDecorations,
      ],
      content: cleanPastedHtml(note.content, false),
      onUpdate: ({ editor: ed }) => {
        lastLocalEditTimeRef.current = Date.now();
        dirtyEditorRef.current = true;
        setSlashMenu(computeSlashState(ed, ed.isEditable));

        if (emitTimerRef.current !== null) {
          window.clearTimeout(emitTimerRef.current);
        }
        emitTimerRef.current = window.setTimeout(() => {
          emitTimerRef.current = null;
          flushEditorUpdateNow(ed);
        }, 120);
      },
      onSelectionUpdate: ({ editor: ed }) => {
        setSlashMenu(computeSlashState(ed, ed.isEditable));
      },
      onBlur: ({ editor: ed }) => {
        flushEditorUpdateNow(ed);
        window.setTimeout(() => setSlashMenu(null), 150);
        onBlurFlushRef.current?.();
      },
      editorProps: {
        handlePaste(_view, event) {
          const clipboard = event.clipboardData;
          const ed = editorRef.current;
          if (!clipboard) return false;

          // 1. Handle pasted image files (compressed + uploaded to Supabase Storage)
          const files = Array.from(clipboard.files || []);
          const imageFile = files.find((f) => f.type.startsWith('image/'));
          if (imageFile) {
            event.preventDefault();
            void handleUploadImageAndInsert(imageFile);
            return true;
          }

          // 2. Clean pasted HTML or convert Markdown from plain text
          const html = clipboard.getData('text/html');
          const rawText = clipboard.getData('text/plain');
          const cleanedText = rawText ? cleanPastedText(rawText) : '';
          const shouldUseHtml =
            Boolean(html) &&
            (hasRichHtmlFormatting(html) || !looksLikeMarkdown(cleanedText));

          if (shouldUseHtml && ed) {
            event.preventDefault();
            ed.chain()
              .focus()
              .insertContent(cleanPastedHtml(html), {
                parseOptions: { preserveWhitespace: false },
              })
              .run();
            removeEmptyParagraphs(ed);
            return true;
          }

          // 3. Smart Paste: clean spaces on meta references and convert Markdown/LaTeX
          if (cleanedText && ed) {
            if (looksLikeMarkdown(cleanedText)) {
              event.preventDefault();
              const convertedHtml = markdownToHtml(cleanedText);
              ed.chain()
                .focus()
                .insertContent(convertedHtml, {
                  parseOptions: { preserveWhitespace: false },
                })
                .run();
              removeEmptyParagraphs(ed);
              return true;
            }
            if (cleanedText !== rawText) {
              event.preventDefault();
              ed.chain().focus().insertContent(cleanedText).run();
              removeEmptyParagraphs(ed);
              return true;
            }
          }

          return false;
        },
        handleDrop(view, event) {
          const files = Array.from(event.dataTransfer?.files || []);
          const imageFile = files.find((f) => f.type.startsWith('image/'));
          if (!imageFile) return false;

          event.preventDefault();
          const coords = view.posAtCoords({
            left: event.clientX,
            top: event.clientY,
          });
          void handleUploadImageAndInsert(
            imageFile,
            coords?.pos ?? view.state.selection.from
          );
          return true;
        },
      },
    });

    useEffect(() => {
      editorRef.current = editor;
    }, [editor]);

    useEffect(() => {
      return () => {
        if (emitTimerRef.current !== null) {
          window.clearTimeout(emitTimerRef.current);
          emitTimerRef.current = null;
        }
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        insertMarkdown(markdown: string) {
          if (!editor || readOnly || !markdown.trim()) return;
          const html = aiMarkdownToHtml(markdown);
          if (!html) return;
          editor.chain().focus().insertContent(html).run();
          removeEmptyParagraphs(editor);
          flushEditorUpdateNow(editor);
        },
        flushPendingContent() {
          flushEditorUpdateNow(editorRef.current);
        },
      }),
      [editor, readOnly, flushEditorUpdateNow]
    );

    // Keep editor read-only in fullscreen or readOnly mode
    useEffect(() => {
      if (!editor) return;
      editor.setEditable(!isFullscreen && !readOnly);
      if (isFullscreen || readOnly) {
        setSlashMenu(null);
      }
    }, [editor, isFullscreen, readOnly]);

    // Selection "Ask AI" floating pill for view-only / fullscreen readers
    useEffect(() => {
      if ((!readOnly && !isFullscreen) || !onAskAiSelection) {
        setReadOnlySelection(null);
        return;
      }

      const updateSelectionPill = () => {
        const wrapper = wrapperRef.current;
        const sel = window.getSelection();
        if (!wrapper || !sel || sel.isCollapsed) {
          setReadOnlySelection(null);
          return;
        }
        const text = sel.toString().trim();
        if (text.length < 2 || !wrapper.contains(sel.anchorNode)) {
          setReadOnlySelection(null);
          return;
        }
        const range = sel.getRangeAt(0);
        const rect = range.getBoundingClientRect();
        if (!rect.width && !rect.height) {
          setReadOnlySelection(null);
          return;
        }
        const top = Math.max(12, rect.top - 42);
        const left = Math.max(
          16,
          Math.min(
            rect.left + rect.width / 2 - 48,
            window.innerWidth - 116
          )
        );
        setReadOnlySelection({ text, top, left });
      };

      document.addEventListener('selectionchange', updateSelectionPill);
      return () =>
        document.removeEventListener('selectionchange', updateSelectionPill);
    }, [readOnly, isFullscreen, onAskAiSelection]);

    // Listen for clicks on KaTeX math nodes to edit them via MathLinkDialog
    useEffect(() => {
      const el = wrapperRef.current;
      if (!el) return;
      const handleEditMath = (e: Event) => {
        if (isFullscreen || readOnly) return;
        const detail = (e as CustomEvent<MathEditDetail>).detail;
        if (!detail) return;
        setDialogMode({
          kind: detail.type,
          initialValue: detail.latex,
          editPos: detail.pos,
          editNodeSize: detail.nodeSize,
        });
      };
      el.addEventListener('folio:edit-math', handleEditMath);
      return () => el.removeEventListener('folio:edit-math', handleEditMath);
    }, [isFullscreen, readOnly]);

    // Load new note content when switching notes or receiving remote/cross-tab sync updates
    useEffect(() => {
      if (!editor) return;

      const applyIncomingContent = (
        rawContent: string,
        preserveViewport: boolean
      ) => {
        const wasFocused = editor.isFocused;
        const prevAnchor = editor.state.selection.anchor;
        const scrollContainer =
          wrapperRef.current?.querySelector('.overflow-y-auto');
        const prevScrollTop = scrollContainer?.scrollTop ?? 0;

        const normalized = cleanPastedHtml(rawContent || '', false);
        lastAppliedRawContentRef.current = rawContent;
        dirtyEditorRef.current = false;
        editor.commands.setContent(normalized, { emitUpdate: false });
        lastEmittedHtmlRef.current = editor.getHTML();

        if (preserveViewport) {
          if (wasFocused) {
            const maxPos = Math.max(0, editor.state.doc.content.size);
            const safePos = Math.min(prevAnchor, maxPos);
            try {
              editor.commands.setTextSelection(safePos);
            } catch {
              // Ignore selection clamp edge cases on atom nodes
            }
          }
          if (scrollContainer) {
            scrollContainer.scrollTop = prevScrollTop;
          }
        }
      };

      if (activeNoteIdRef.current !== note.id) {
        flushEditorUpdateNow(editor);
        activeNoteIdRef.current = note.id;
        lastLocalEditTimeRef.current = 0;
        setSlashMenu(null);
        applyIncomingContent(note.content || '', false);
        return;
      }

      if (
        note.content === lastEmittedHtmlRef.current ||
        note.content === lastAppliedRawContentRef.current
      ) {
        return;
      }

      const activelyTypingHere =
        typeof document !== 'undefined' &&
        document.hasFocus() &&
        editor.isFocused &&
        Date.now() - lastLocalEditTimeRef.current < 1500;

      if (!activelyTypingHere) {
        applyIncomingContent(note.content || '', true);
        return;
      }

      const deferredTimer = window.setTimeout(() => {
        if (
          activeNoteIdRef.current === note.id &&
          note.content !== lastEmittedHtmlRef.current &&
          note.content !== lastAppliedRawContentRef.current &&
          Date.now() - lastLocalEditTimeRef.current >= 1500
        ) {
          applyIncomingContent(note.content || '', true);
        }
      }, 1550);

      return () => window.clearTimeout(deferredTimer);
    }, [editor, note.id, note.content, flushEditorUpdateNow]);

    const handleInsertImageFile = async (file: File) => {
      await handleUploadImageAndInsert(file);
    };

    const handleExportMarkdown = () => {
      if (!editor) return;
      const md = `# ${note.title || 'Untitled'}\n\n${htmlToMarkdown(editor.getHTML())}`;
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(note.title || 'untitled').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase()}.md`;
      a.click();
      URL.revokeObjectURL(url);
    };

    const handleExportPdf = () => {
      if (typeof window !== 'undefined') {
        window.print();
      }
    };

    const handleCopyMarkdown = () => {
      if (!editor) return;
      const md = `# ${note.title || 'Untitled'}\n\n${htmlToMarkdown(editor.getHTML())}`;
      navigator.clipboard?.writeText(md);
    };

    const handleRenderMarkdown = useCallback((): boolean => {
      if (!editor || readOnly) return false;
      const { from, to, $from, $to } = editor.state.selection;

      if (from !== to) {
        const selectedText = editor.state.doc.textBetween(
          from,
          to,
          '\n',
          '\ufffc'
        );
        if (!selectedText.trim() || selectedText.includes('\ufffc')) {
          return false;
        }
        let html = markdownToHtml(selectedText);
        if (!html) return false;

        if ($from.sameParent($to)) {
          const parentStart = $from.start();
          const parentEnd = $from.end();
          if (from > parentStart || to < parentEnd) {
            html = unwrapSingleParagraphHtml(html);
          }
        }

        editor
          .chain()
          .focus()
          .insertContentAt({ from, to }, html, {
            parseOptions: { preserveWhitespace: false },
          })
          .run();
        removeEmptyParagraphs(editor);
        flushEditorUpdateNow(editor);
        return true;
      }

      const runs: PlainParagraphNode[][] = [];
      let currentRun: PlainParagraphNode[] = [];
      editor.state.doc.forEach((node, offset) => {
        if (isPlainTextParagraph(node)) {
          currentRun.push({
            from: offset,
            to: offset + node.nodeSize,
            text: extractPlainParagraphText(node),
          });
        } else if (currentRun.length > 0) {
          runs.push(currentRun);
          currentRun = [];
        }
      });
      if (currentRun.length > 0) {
        runs.push(currentRun);
      }

      const chunks = runs
        .flatMap((run) => groupMarkdownParagraphs(run))
        .sort((a, b) => b.from - a.from);

      if (chunks.length === 0) return false;

      for (const chunk of chunks) {
        editor
          .chain()
          .insertContentAt({ from: chunk.from, to: chunk.to }, chunk.html, {
            parseOptions: { preserveWhitespace: false },
          })
          .run();
      }
      removeEmptyParagraphs(editor);
      flushEditorUpdateNow(editor);
      return true;
    }, [editor, readOnly, flushEditorUpdateNow]);

    const openLinkDialog = () => {
      if (!editor) return;
      setDialogMode({
        kind: 'link',
        initialValue: editor.getAttributes('link').href || '',
      });
    };

    const handleDialogConfirm = (val: string) => {
      if (!editor || !dialogMode) return;
      if (dialogMode.kind === 'link') {
        const safeHref = sanitizeLinkUrl(val);
        if (!safeHref) {
          editor.chain().focus().extendMarkRange('link').unsetLink().run();
        } else {
          editor
            .chain()
            .focus()
            .extendMarkRange('link')
            .setLink({ href: safeHref })
            .run();
        }
      } else if (
        dialogMode.editPos !== undefined &&
        dialogMode.editNodeSize !== undefined
      ) {
        if (!val) {
          editor
            .chain()
            .focus()
            .deleteRange({
              from: dialogMode.editPos,
              to: dialogMode.editPos + dialogMode.editNodeSize,
            })
            .run();
        } else {
          editor
            .chain()
            .focus()
            .setNodeSelection(dialogMode.editPos)
            .updateAttributes(dialogMode.kind, { latex: val })
            .run();
        }
      } else if (val) {
        editor
          .chain()
          .focus()
          .insertContent({
            type: dialogMode.kind,
            attrs: { latex: val },
          })
          .run();
      }
      setDialogMode(null);
    };

    const handleDialogRemove = () => {
      if (!editor || !dialogMode) return;
      if (dialogMode.kind === 'link') {
        editor.chain().focus().extendMarkRange('link').unsetLink().run();
      } else if (
        dialogMode.editPos !== undefined &&
        dialogMode.editNodeSize !== undefined
      ) {
        editor
          .chain()
          .focus()
          .deleteRange({
            from: dialogMode.editPos,
            to: dialogMode.editPos + dialogMode.editNodeSize,
          })
          .run();
      }
      setDialogMode(null);
    };

    const handleAskAiFromEditorSelection = () => {
      if (!editor || !onAskAiSelection) return;
      const { from, to } = editor.state.selection;
      if (from === to) return;
      const selected = editor.state.doc.textBetween(from, to, ' ').trim();
      if (selected) {
        onAskAiSelection(selected);
      }
    };

    const bubbleBtn = (active: boolean) =>
      `p-1.5 rounded transition-colors cursor-pointer ${
        active
          ? 'bg-[var(--accent)] text-white'
          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]'
      }`;

    const readingMinutes = note.readingTime > 0 ? note.readingTime : 0;
    const comprehensionMinutes = readingMinutes * 3;

    return (
      <div ref={wrapperRef} className="relative flex flex-col flex-1 min-h-0 print-editor-root">
        {!isFullscreen && !readOnly && (
          <EditorToolbar
            editor={editor}
            isFullscreen={isFullscreen}
            onToggleFullscreen={onToggleFullscreen}
            onInsertImageFile={handleInsertImageFile}
            onRenderMarkdown={handleRenderMarkdown}
            onExportMarkdown={handleExportMarkdown}
            onExportPdf={handleExportPdf}
            onCopyMarkdown={handleCopyMarkdown}
            highlightColons={highlightColons}
            highlightQuotes={highlightQuotes}
            onToggleHighlightColons={onToggleHighlightColons}
            onToggleHighlightQuotes={onToggleHighlightQuotes}
            onOpenLinkDialog={openLinkDialog}
            onOpenInlineMathDialog={() =>
              setDialogMode({ kind: 'mathInline', initialValue: '' })
            }
            onOpenBlockMathDialog={() =>
              setDialogMode({ kind: 'mathBlock', initialValue: '' })
            }
          />
        )}

        {isUploadingImage && (
          <div className="absolute top-12 right-4 z-40 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[var(--border-color)] folio-modal-surface text-xs text-[var(--text-secondary)] shadow-md no-print">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-strong)]" />
            <span>Optimizing image…</span>
          </div>
        )}

        {editor && !isFullscreen && !readOnly && (
          <BubbleMenu
            editor={editor}
            shouldShow={({ editor: ed, from, to }) =>
              from !== to && !ed.isActive('image')
            }
            className="flex items-center gap-0.5 px-1.5 py-1 max-w-[calc(100vw-1.5rem)] overflow-x-auto no-scrollbar rounded-xl border border-[var(--border-color)] folio-modal-surface no-print"
          >
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleBold().run()}
              className={bubbleBtn(editor.isActive('bold'))}
              title="Bold"
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleItalic().run()}
              className={bubbleBtn(editor.isActive('italic'))}
              title="Italic"
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleUnderline().run()}
              className={bubbleBtn(editor.isActive('underline'))}
              title="Underline"
            >
              <UnderlineIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleStrike().run()}
              className={bubbleBtn(editor.isActive('strike'))}
              title="Strikethrough"
            >
              <Strikethrough className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleCode().run()}
              className={bubbleBtn(editor.isActive('code'))}
              title="Inline Code"
            >
              <Code className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                editor.chain().focus().toggleHeading({ level: 2 }).run()
              }
              className={bubbleBtn(editor.isActive('heading', { level: 2 }))}
              title="Heading 2"
            >
              <Heading2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={openLinkDialog}
              className={bubbleBtn(editor.isActive('link'))}
              title="Link"
            >
              <LinkIcon className="w-3.5 h-3.5" />
            </button>
            {(() => {
              const { from, to } = editor.state.selection;
              const selText =
                from !== to
                  ? editor.state.doc.textBetween(from, to, '\n', '\ufffc')
                  : '';
              return (
                Boolean(selText) &&
                !selText.includes('\ufffc') &&
                looksLikeMarkdown(selText)
              );
            })() && (
              <>
                <div className="w-px h-3.5 bg-[var(--border-color)] mx-0.5" />
                <button
                  type="button"
                  onClick={() => handleRenderMarkdown()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white transition-colors cursor-pointer shrink-0"
                  title="Render selected Markdown"
                >
                  <Wand2 className="w-3 h-3" />
                  <span>Render</span>
                </button>
              </>
            )}
            {onAskAiSelection && (
              <>
                <div className="w-px h-3.5 bg-[var(--border-color)] mx-0.5" />
                <button
                  type="button"
                  onClick={handleAskAiFromEditorSelection}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-[var(--accent-soft)] text-[var(--accent-strong)] hover:bg-[var(--accent)] hover:text-white transition-colors cursor-pointer shrink-0"
                  title="Ask Folio AI to explain selection"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Ask AI</span>
                </button>
              </>
            )}
          </BubbleMenu>
        )}

        {readOnlySelection && onAskAiSelection && (
          <button
            type="button"
            style={{
              top: `${readOnlySelection.top}px`,
              left: `${readOnlySelection.left}px`,
            }}
            onMouseDown={(e) => {
              e.preventDefault();
              const text = readOnlySelection.text;
              setReadOnlySelection(null);
              onAskAiSelection(text);
            }}
            className="fixed z-50 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[var(--accent)]/50 folio-modal-surface text-xs font-semibold text-[var(--accent-strong)] shadow-xl hover:bg-[var(--accent)] hover:text-white transition-colors cursor-pointer no-print"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Ask AI</span>
          </button>
        )}

        <SlashCommandMenu
          editor={editor}
          state={slashMenu}
          onClose={() => setSlashMenu(null)}
          onOpenInlineMath={() =>
            setDialogMode({ kind: 'mathInline', initialValue: '' })
          }
          onOpenBlockMath={() =>
            setDialogMode({ kind: 'mathBlock', initialValue: '' })
          }
        />

        <div
          className={`flex-1 overflow-y-auto px-4 sm:px-6 print-scroll-container ${
            isFullscreen
              ? 'pt-8 pb-20 overscroll-y-none'
              : 'py-4 sm:py-6'
          }`}
        >
          <div
            className={`${
              isFullscreen ? 'max-w-3xl mx-auto' : 'max-w-4xl w-full'
            } tiptap-editor${highlightColons ? '' : ' folio-no-colon-highlights'}${
              highlightQuotes ? '' : ' folio-no-quote-highlights'
            }`}
          >
            {note.title && (
              <h1
                style={{ fontFamily: 'var(--font-serif)' }}
                className={`${
                  isFullscreen ? 'block' : 'hidden print:block'
                } text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)] mb-5`}
              >
                {note.title}
              </h1>
            )}
            <EditorContent editor={editor} />
            <div
              className="mt-4 pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)] select-none no-print"
              aria-label="Note time estimates"
            >
              <span>
                Reading time:{' '}
                <strong className="font-medium text-[var(--text-secondary)]">
                  {readingMinutes > 0 ? `${readingMinutes} min` : '< 1 min'}
                </strong>
              </span>
              <span className="opacity-40">·</span>
              <span>
                Test comprehension time:{' '}
                <strong className="font-medium text-[var(--text-secondary)]">
                  {comprehensionMinutes > 0
                    ? `${comprehensionMinutes} min`
                    : '< 3 min'}
                </strong>
              </span>
            </div>
          </div>
        </div>

        {isFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            className="fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] right-4 sm:right-6 z-50 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-[var(--border-color)] folio-modal-surface text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-secondary)] transition-all cursor-pointer no-print"
            title="Exit Fullscreen (Esc)"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
        )}

        <MathLinkDialog
          mode={dialogMode}
          onConfirm={handleDialogConfirm}
          onRemove={
            dialogMode &&
            ((dialogMode.kind === 'link' && editor?.isActive('link')) ||
              (dialogMode.kind !== 'link' && dialogMode.editPos !== undefined))
              ? handleDialogRemove
              : undefined
          }
          onClose={() => setDialogMode(null)}
        />
      </div>
    );
  }
);
RichTextEditor.displayName = 'RichTextEditor';

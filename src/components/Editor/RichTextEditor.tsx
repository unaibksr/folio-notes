import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import { TextStyle, Color, FontFamily } from '@tiptap/extension-text-style';
import TextAlign from '@tiptap/extension-text-align';
import { Table, TableRow, TableCell, TableHeader } from '@tiptap/extension-table';
import { ResizableImage } from '../../editor/extensions/ResizableImage';
import Placeholder from '@tiptap/extension-placeholder';
import {
  ArrowLeft,
  Bold,
  Code,
  Heading2,
  Italic,
  Link as LinkIcon,
  Strikethrough,
  Underline as UnderlineIcon,
} from 'lucide-react';
import type { Note } from '../../types/note';
import { SmartDecorations } from '../../editor/extensions/SmartDecorations';
import { MathBlock, MathInline, type MathEditDetail } from '../../editor/extensions/MathExtension';
import {
  aiMarkdownToHtml,
  cleanPastedHtml,
  cleanPastedText,
  hasRichHtmlFormatting,
  htmlToMarkdown,
  looksLikeMarkdown,
  markdownToHtml,
} from '../../utils/markdown';
import { EditorToolbar } from './EditorToolbar';
import { MathLinkDialog, type DialogMode } from './MathLinkDialog';

export interface RichTextEditorHandle {
  insertMarkdown: (markdown: string) => void;
}

interface RichTextEditorProps {
  note: Note;
  isFullscreen: boolean;
  readOnly?: boolean;
  onToggleFullscreen: () => void;
  onChangeContent: (html: string, plainText: string) => void;
  onBlurFlush?: () => void;
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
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
    // Remove trailing <br> (hardBreak) at the end of a paragraph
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

  // Sort descending so deletions don't shift earlier positions
  ranges.sort((a, b) => b.from - a.from);
  let tr = state.tr;
  for (const r of ranges) {
    tr = tr.delete(r.from, r.to);
  }
  view.dispatch(tr);
}

export const RichTextEditor = forwardRef<RichTextEditorHandle, RichTextEditorProps>(({
  note,
  isFullscreen,
  readOnly = false,
  onToggleFullscreen,
  onChangeContent,
  onBlurFlush,
}, ref) => {
  const activeNoteIdRef = useRef(note.id);
  const lastEmittedHtmlRef = useRef(note.content);
  const lastAppliedRawContentRef = useRef(note.content);
  const lastLocalEditTimeRef = useRef(0);
  const onChangeRef = useRef(onChangeContent);
  const onBlurFlushRef = useRef(onBlurFlush);
  const editorRef = useRef<Editor | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [dialogMode, setDialogMode] = useState<DialogMode | null>(null);

  useEffect(() => {
    onChangeRef.current = onChangeContent;
  }, [onChangeContent]);

  useEffect(() => {
    onBlurFlushRef.current = onBlurFlush;
  }, [onBlurFlush]);

  const editor = useEditor({
    editable: !readOnly,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] },
        link: {
          openOnClick: false,
          HTMLAttributes: {
            rel: 'noopener noreferrer',
            target: '_blank',
          },
        },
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
          'Begin writing… Paste Markdown or $LaTeX$, drop images, or type in Urdu/RTL.',
      }),
      MathInline,
      MathBlock,
      SmartDecorations,
    ],
    content: cleanPastedHtml(note.content, false),
    onUpdate: ({ editor: ed }) => {
      const html = ed.getHTML();
      lastEmittedHtmlRef.current = html;
      lastAppliedRawContentRef.current = html;
      lastLocalEditTimeRef.current = Date.now();
      onChangeRef.current(html, ed.getText());
    },
    onBlur: () => {
      onBlurFlushRef.current?.();
    },
    editorProps: {
      handlePaste(view, event) {
        const clipboard = event.clipboardData;
        const ed = editorRef.current;
        if (!clipboard) return false;

        // 1. Handle pasted image files
        const files = Array.from(clipboard.files || []);
        const imageFile = files.find((f) => f.type.startsWith('image/'));
        if (imageFile) {
          event.preventDefault();
          fileToDataUrl(imageFile).then((src) => {
            const { schema } = view.state;
            const node = schema.nodes.image?.create({ src });
            if (node) {
              const tr = view.state.tr.replaceSelectionWith(node);
              view.dispatch(tr);
            }
          });
          return true;
        }

        // 2. Clean pasted HTML or convert Markdown from plain text
        const html = clipboard.getData('text/html');
        const rawText = clipboard.getData('text/plain');
        const cleanedText = rawText ? cleanPastedText(rawText) : '';
        const shouldUseHtml =
          Boolean(html) && (hasRichHtmlFormatting(html) || !looksLikeMarkdown(cleanedText));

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

        fileToDataUrl(imageFile).then((src) => {
          const { schema } = view.state;
          const node = schema.nodes.image?.create({ src });
          if (node) {
            const pos = coords?.pos ?? view.state.selection.from;
            const tr = view.state.tr.insert(pos, node);
            view.dispatch(tr);
          }
        });
        return true;
      },
    },
  });

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  useImperativeHandle(
    ref,
    () => ({
      insertMarkdown(markdown: string) {
        if (!editor || readOnly || !markdown.trim()) return;
        const html = aiMarkdownToHtml(markdown);
        if (!html) return;
        editor.chain().focus().insertContent(html).run();
        removeEmptyParagraphs(editor);
      },
    }),
    [editor, readOnly]
  );

  // Keep editor read-only in fullscreen or readOnly mode
  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!isFullscreen && !readOnly);
  }, [editor, isFullscreen, readOnly]);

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

    const applyIncomingContent = (rawContent: string, preserveViewport: boolean) => {
      const wasFocused = editor.isFocused;
      const prevAnchor = editor.state.selection.anchor;
      const scrollContainer = wrapperRef.current?.querySelector('.overflow-y-auto');
      const prevScrollTop = scrollContainer?.scrollTop ?? 0;

      const normalized = cleanPastedHtml(rawContent || '', false);
      lastAppliedRawContentRef.current = rawContent;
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
      activeNoteIdRef.current = note.id;
      lastLocalEditTimeRef.current = 0;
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

    // If user is mid-keystroke when a remote update arrives, re-check once typing pauses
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
  }, [editor, note.id, note.content]);

  const handleInsertImageFile = async (file: File) => {
    if (!editor) return;
    const src = await fileToDataUrl(file);
    editor.chain().focus().setImage({ src }).run();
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

  const handleCopyMarkdown = () => {
    if (!editor) return;
    const md = `# ${note.title || 'Untitled'}\n\n${htmlToMarkdown(editor.getHTML())}`;
    navigator.clipboard?.writeText(md);
  };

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
      if (!val) {
        editor.chain().focus().extendMarkRange('link').unsetLink().run();
      } else {
        editor.chain().focus().extendMarkRange('link').setLink({ href: val }).run();
      }
    } else if (dialogMode.editPos !== undefined && dialogMode.editNodeSize !== undefined) {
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
    } else if (dialogMode.editPos !== undefined && dialogMode.editNodeSize !== undefined) {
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

  const bubbleBtn = (active: boolean) =>
    `p-1.5 rounded transition-colors cursor-pointer ${
      active
        ? 'bg-[var(--accent)] text-white'
        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]'
    }`;

  return (
    <div ref={wrapperRef} className="relative flex flex-col flex-1 min-h-0">
      {!isFullscreen && !readOnly && (
        <EditorToolbar
          editor={editor}
          isFullscreen={isFullscreen}
          onToggleFullscreen={onToggleFullscreen}
          onInsertImageFile={handleInsertImageFile}
          onExportMarkdown={handleExportMarkdown}
          onCopyMarkdown={handleCopyMarkdown}
          onOpenLinkDialog={openLinkDialog}
          onOpenInlineMathDialog={() =>
            setDialogMode({ kind: 'mathInline', initialValue: '' })
          }
          onOpenBlockMathDialog={() =>
            setDialogMode({ kind: 'mathBlock', initialValue: '' })
          }
        />
      )}

      {editor && !isFullscreen && !readOnly && (
        <BubbleMenu
          editor={editor}
          shouldShow={({ editor: ed, from, to }) => from !== to && !ed.isActive('image')}
          className="flex items-center gap-0.5 px-1.5 py-1 max-w-[calc(100vw-1.5rem)] overflow-x-auto no-scrollbar rounded-xl border border-[var(--border-color)] folio-modal-surface"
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
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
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
        </BubbleMenu>
      )}

      <div className={`flex-1 overflow-y-auto px-4 sm:px-6 ${isFullscreen ? 'pt-8 pb-20 overscroll-y-none' : 'py-4 sm:py-6'}`}>
        <div className={`${isFullscreen ? 'max-w-3xl mx-auto' : 'max-w-4xl w-full'} tiptap-editor`}>
          {isFullscreen && note.title && (
            <h1
              style={{ fontFamily: 'var(--font-serif)' }}
              className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)] mb-5"
            >
              {note.title}
            </h1>
          )}
          <EditorContent editor={editor} />
          <div
            className="mt-4 pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)] select-none"
            aria-label="Note time estimates"
          >
            <span>
              Reading time:{' '}
              <strong className="font-medium text-[var(--text-secondary)]">
                {note.readingTime > 0 ? `${note.readingTime * 2} min` : '< 1 min'}
              </strong>
            </span>
            <span className="opacity-40">·</span>
            <span>
              Test comprehension time:{' '}
              <strong className="font-medium text-[var(--text-secondary)]">
                {note.readingTime > 0 ? `${note.readingTime * 2 * 3} min` : '< 3 min'}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {isFullscreen && (
        <button
          type="button"
          onClick={onToggleFullscreen}
          className="fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] right-4 sm:right-6 z-50 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-[var(--border-color)] folio-modal-surface text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-secondary)] transition-all cursor-pointer"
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
});
RichTextEditor.displayName = 'RichTextEditor';

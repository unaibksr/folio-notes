import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import {
  CodeSquare,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  ListTodo,
  Minus,
  Quote,
  Sigma,
  Table as TableIcon,
} from 'lucide-react';

export interface SlashMenuState {
  open: boolean;
  query: string;
  rangeFrom: number;
  rangeTo: number;
  top: number;
  left: number;
}

interface SlashCommandItem {
  id: string;
  label: string;
  description: string;
  keywords: string[];
  icon: React.ReactNode;
  run: (editor: Editor) => void;
}

interface SlashCommandMenuProps {
  editor: Editor | null;
  state: SlashMenuState | null;
  onClose: () => void;
  onOpenInlineMath: () => void;
  onOpenBlockMath: () => void;
}

const SlashCommandMenuInner: React.FC<{
  editor: Editor;
  state: SlashMenuState;
  filtered: SlashCommandItem[];
  onClose: () => void;
}> = ({ editor, state, filtered, onClose }) => {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const el = container.querySelector<HTMLElement>(
      `[data-slash-idx="${selectedIndex}"]`
    );
    el?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  useEffect(() => {
    const executeItem = (item: SlashCommandItem) => {
      editor
        .chain()
        .focus()
        .deleteRange({ from: state.rangeFrom, to: state.rangeTo })
        .run();
      onClose();
      item.run(editor);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (filtered.length === 0) {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setSelectedIndex((prev) => (prev + 1) % filtered.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setSelectedIndex(
          (prev) => (prev - 1 + filtered.length) % filtered.length
        );
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        const target = filtered[selectedIndex] ?? filtered[0];
        if (target) executeItem(target);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [state, editor, filtered, selectedIndex, onClose]);

  return (
    <div
      ref={containerRef}
      style={{
        top: `${state.top}px`,
        left: `${state.left}px`,
      }}
      className="fixed z-50 w-64 max-h-72 overflow-y-auto rounded-xl border border-[var(--border-color)] folio-modal-surface p-1.5 shadow-2xl no-print"
      role="listbox"
      aria-label="Slash commands"
    >
      <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        Insert Block
      </div>
      {filtered.map((item, idx) => (
        <button
          key={item.id}
          type="button"
          data-slash-idx={idx}
          onMouseDown={(e) => {
            e.preventDefault();
            editor
              .chain()
              .focus()
              .deleteRange({ from: state.rangeFrom, to: state.rangeTo })
              .run();
            onClose();
            item.run(editor);
          }}
          onMouseEnter={() => setSelectedIndex(idx)}
          className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
            idx === selectedIndex
              ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]'
          }`}
        >
          <span className="w-7 h-7 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] flex items-center justify-center text-[var(--accent-strong)] shrink-0">
            {item.icon}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold truncate">{item.label}</div>
            <div className="text-[10px] text-[var(--text-muted)] truncate">
              {item.description}
            </div>
          </div>
        </button>
      ))}
    </div>
  );
};

export const SlashCommandMenu: React.FC<SlashCommandMenuProps> = ({
  editor,
  state,
  onClose,
  onOpenInlineMath,
  onOpenBlockMath,
}) => {

  const commands = useMemo<SlashCommandItem[]>(
    () => [
      {
        id: 'h1',
        label: 'Heading 1',
        description: 'Large section title',
        keywords: ['h1', 'heading1', 'title'],
        icon: <Heading1 className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleHeading({ level: 1 }).run(),
      },
      {
        id: 'h2',
        label: 'Heading 2',
        description: 'Medium topic heading',
        keywords: ['h2', 'heading2', 'subtitle'],
        icon: <Heading2 className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleHeading({ level: 2 }).run(),
      },
      {
        id: 'h3',
        label: 'Heading 3',
        description: 'Sub-section heading',
        keywords: ['h3', 'heading3'],
        icon: <Heading3 className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleHeading({ level: 3 }).run(),
      },
      {
        id: 'todo',
        label: 'Task Checklist',
        description: 'Interactive to-do checkboxes',
        keywords: ['todo', 'task', 'check', 'checklist', 'box'],
        icon: <ListTodo className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleTaskList().run(),
      },
      {
        id: 'bullet',
        label: 'Bullet List',
        description: 'Simple bulleted points',
        keywords: ['bullet', 'ul', 'list'],
        icon: <List className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleBulletList().run(),
      },
      {
        id: 'ordered',
        label: 'Numbered List',
        description: 'Ordered step-by-step items',
        keywords: ['number', 'ordered', 'ol', 'steps'],
        icon: <ListOrdered className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleOrderedList().run(),
      },
      {
        id: 'math-block',
        label: 'Block Equation ($$)',
        description: 'Display KaTeX math formula',
        keywords: ['math', 'equation', 'latex', 'formula', 'katex'],
        icon: <Sigma className="w-4 h-4" />,
        run: () => onOpenBlockMath(),
      },
      {
        id: 'math-inline',
        label: 'Inline Math ($)',
        description: 'Inline mathematical expression',
        keywords: ['inline', 'symbol', 'math'],
        icon: <Sigma className="w-4 h-4" />,
        run: () => onOpenInlineMath(),
      },
      {
        id: 'code',
        label: 'Code Block',
        description: 'Syntax-highlighted code snippet',
        keywords: ['code', 'pre', 'snippet'],
        icon: <CodeSquare className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleCodeBlock().run(),
      },
      {
        id: 'table',
        label: '3×3 Table',
        description: 'Structured rows and columns',
        keywords: ['table', 'grid', 'rows'],
        icon: <TableIcon className="w-4 h-4" />,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
            .run(),
      },
      {
        id: 'quote',
        label: 'Blockquote',
        description: 'Callout or quotation block',
        keywords: ['quote', 'blockquote', 'callout'],
        icon: <Quote className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleBlockquote().run(),
      },
      {
        id: 'divider',
        label: 'Divider Line',
        description: 'Visual horizontal separator',
        keywords: ['hr', 'divider', 'line', 'rule'],
        icon: <Minus className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().setHorizontalRule().run(),
      },
    ],
    [onOpenBlockMath, onOpenInlineMath]
  );

  const filtered = useMemo(() => {
    if (!state?.open) return [];
    const q = state.query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) ||
        cmd.keywords.some((k) => k.includes(q))
    );
  }, [commands, state]);

  if (!state?.open || !editor || filtered.length === 0) return null;

  return (
    <SlashCommandMenuInner
      key={`${state.rangeFrom}:${state.query}`}
      editor={editor}
      state={state}
      filtered={filtered}
      onClose={onClose}
    />
  );
};

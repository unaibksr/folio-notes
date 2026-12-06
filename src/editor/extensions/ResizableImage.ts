import Image from '@tiptap/extension-image';
import { NodeSelection } from '@tiptap/pm/state';

type CornerDirection = 'nw' | 'ne' | 'sw' | 'se';

const CORNERS: Array<{
  dir: CornerDirection;
  cursor: string;
  isLeft: boolean;
  isTop: boolean;
}> = [
  { dir: 'nw', cursor: 'nwse-resize', isLeft: true, isTop: true },
  { dir: 'ne', cursor: 'nesw-resize', isLeft: false, isTop: true },
  { dir: 'sw', cursor: 'nesw-resize', isLeft: true, isTop: false },
  { dir: 'se', cursor: 'nwse-resize', isLeft: false, isTop: false },
];

const SIZE_PRESETS = [
  { label: '25%', ratio: 0.25 },
  { label: '50%', ratio: 0.5 },
  { label: '75%', ratio: 0.75 },
  { label: '100%', ratio: 1 },
] as const;

const MIN_IMAGE_WIDTH = 64;

function parseNumericWidth(raw: string | null): number | null {
  if (!raw) return null;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
}

export const ResizableImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (element) => {
          const el = element as HTMLElement;
          return (
            parseNumericWidth(el.getAttribute('width')) ??
            parseNumericWidth(el.style.width)
          );
        },
        renderHTML: (attributes) => {
          if (!attributes.width) return {};
          return { width: String(Math.round(Number(attributes.width))) };
        },
      },
      height: {
        default: null,
        parseHTML: () => null,
        renderHTML: () => ({}),
      },
    };
  },

  addNodeView() {
    return ({ node, getPos, editor }) => {
      let currentNode = node;
      let isResizing = false;

      const dom = document.createElement('div');
      dom.className = 'folio-image-node';
      dom.setAttribute('data-type', 'resizable-image');

      const frame = document.createElement('div');
      frame.className = 'folio-image-frame';

      const img = document.createElement('img');
      img.className = 'folio-image-el';
      img.draggable = false;

      const badge = document.createElement('div');
      badge.className = 'folio-image-size-badge';

      const toolbar = document.createElement('div');
      toolbar.className = 'folio-image-toolbar';

      const getNaturalAspectRatio = (): number => {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          return img.naturalWidth / img.naturalHeight;
        }
        const rect = img.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          return rect.width / rect.height;
        }
        return 1;
      };

      const getMaxContainerWidth = (): number => {
        const parentWidth = dom.parentElement?.clientWidth || dom.clientWidth;
        return Math.max(MIN_IMAGE_WIDTH, parentWidth || 680);
      };

      const updateBadge = (renderedWidth?: number) => {
        const w = Math.round(renderedWidth ?? img.getBoundingClientRect().width);
        if (w <= 0) {
          badge.textContent = '';
          return;
        }
        const h = Math.round(w / getNaturalAspectRatio());
        badge.textContent = `${w} × ${h}`;
      };

      const syncAttributesToDom = (targetNode: typeof currentNode) => {
        const { src, alt, title, width } = targetNode.attrs;
        if (src) {
          if (img.getAttribute('src') !== src) img.src = src;
        } else {
          img.removeAttribute('src');
        }
        if (alt) img.alt = alt;
        else img.removeAttribute('alt');
        if (title) img.title = title;
        else img.removeAttribute('title');

        if (width && Number(width) > 0) {
          const rounded = Math.round(Number(width));
          frame.style.width = `${rounded}px`;
          img.style.width = '100%';
          img.style.height = 'auto';
        } else {
          frame.style.width = '';
          img.style.width = '';
          img.style.height = 'auto';
        }
      };

      const commitWidth = (newWidth: number | null) => {
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (pos === undefined) return;
        const normalized = newWidth !== null ? Math.round(newWidth) : null;
        if (normalized === currentNode.attrs.width) return;

        editor
          .chain()
          .focus(undefined, { scrollIntoView: false })
          .setNodeSelection(pos)
          .updateAttributes(this.name, { width: normalized, height: null })
          .run();
      };

      const selectThisNode = () => {
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (pos === undefined) return;
        const { state, view } = editor;
        if (
          state.selection instanceof NodeSelection &&
          state.selection.from === pos
        ) {
          return;
        }
        const tr = state.tr.setSelection(NodeSelection.create(state.doc, pos));
        view.dispatch(tr);
      };

      img.addEventListener('load', () => {
        updateBadge();
      });

      img.addEventListener('click', (e) => {
        if (!editor.isEditable) return;
        e.preventDefault();
        selectThisNode();
      });

      // Build preset buttons (25%, 50%, 75%, 100%, Reset)
      for (const preset of SIZE_PRESETS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'folio-image-preset-btn';
        btn.textContent = preset.label;
        btn.title = `Resize to ${preset.label} width`;
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!editor.isEditable) return;
          const maxW = getMaxContainerWidth();
          const targetW = Math.max(MIN_IMAGE_WIDTH, Math.round(maxW * preset.ratio));
          commitWidth(targetW);
        });
        toolbar.appendChild(btn);
      }

      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'folio-image-preset-btn';
      resetBtn.textContent = 'Reset';
      resetBtn.title = 'Reset to original size';
      resetBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!editor.isEditable) return;
        commitWidth(null);
      });
      toolbar.appendChild(resetBtn);

      // Build 4 corner drag handles using Pointer Events (mouse + touch + pen)
      for (const corner of CORNERS) {
        const handle = document.createElement('button');
        handle.type = 'button';
        handle.tabIndex = -1;
        handle.setAttribute('aria-label', `Resize image (${corner.dir})`);
        handle.className = `folio-image-handle folio-image-handle-${corner.dir}`;
        handle.style.cursor = corner.cursor;

        let startX = 0;
        let startY = 0;
        let startWidth = 0;
        let startHeight = 0;
        let aspectRatio = 1;
        let maxAllowedWidth = 680;
        let latestWidth = 0;

        const onPointerMove = (moveEvent: PointerEvent) => {
          if (!isResizing) return;
          const dx = moveEvent.clientX - startX;
          const dy = moveEvent.clientY - startY;
          const signedDx = corner.isLeft ? -dx : dx;
          const signedDy = corner.isTop ? -dy : dy;

          // Choose primary axis delta while locking strictly to the original aspect ratio
          const rawWidth =
            Math.abs(signedDx) >= Math.abs(signedDy * aspectRatio)
              ? startWidth + signedDx
              : (startHeight + signedDy) * aspectRatio;

          latestWidth = Math.round(
            Math.max(MIN_IMAGE_WIDTH, Math.min(maxAllowedWidth, rawWidth))
          );

          frame.style.width = `${latestWidth}px`;
          img.style.width = '100%';
          img.style.height = 'auto';
          updateBadge(latestWidth);
        };

        const finishResize = (endEvent: PointerEvent) => {
          if (!isResizing) return;
          isResizing = false;
          dom.classList.remove('is-resizing');
          if (handle.hasPointerCapture(endEvent.pointerId)) {
            handle.releasePointerCapture(endEvent.pointerId);
          }
          handle.removeEventListener('pointermove', onPointerMove);
          handle.removeEventListener('pointerup', finishResize);
          handle.removeEventListener('pointercancel', finishResize);

          if (latestWidth > 0) {
            commitWidth(latestWidth);
          }
        };

        handle.addEventListener('pointerdown', (downEvent) => {
          if (!editor.isEditable) return;
          downEvent.preventDefault();
          downEvent.stopPropagation();

          selectThisNode();
          isResizing = true;
          dom.classList.add('is-resizing');

          const rect = img.getBoundingClientRect();
          startX = downEvent.clientX;
          startY = downEvent.clientY;
          startWidth = rect.width || img.naturalWidth || 200;
          startHeight = rect.height || img.naturalHeight || 200;
          aspectRatio = getNaturalAspectRatio();
          maxAllowedWidth = getMaxContainerWidth();
          latestWidth = Math.round(startWidth);

          handle.setPointerCapture(downEvent.pointerId);
          handle.addEventListener('pointermove', onPointerMove);
          handle.addEventListener('pointerup', finishResize);
          handle.addEventListener('pointercancel', finishResize);
          updateBadge(latestWidth);
        });

        frame.appendChild(handle);
      }

      frame.appendChild(img);
      frame.appendChild(badge);
      dom.appendChild(frame);
      dom.appendChild(toolbar);

      syncAttributesToDom(currentNode);
      requestAnimationFrame(() => updateBadge());

      return {
        dom,
        update(updatedNode) {
          if (updatedNode.type.name !== currentNode.type.name) return false;
          currentNode = updatedNode;
          if (!isResizing) {
            syncAttributesToDom(updatedNode);
            requestAnimationFrame(() => updateBadge());
          }
          return true;
        },
        selectNode() {
          dom.classList.add('is-selected');
          updateBadge();
        },
        deselectNode() {
          dom.classList.remove('is-selected');
        },
        stopEvent(event) {
          const target = event.target as HTMLElement | null;
          if (!target) return false;
          return Boolean(
            target.closest('.folio-image-handle') ||
              target.closest('.folio-image-toolbar')
          );
        },
        ignoreMutation() {
          return true;
        },
      };
    };
  },
});

import type katexType from 'katex';

export type KatexModule = typeof katexType;

let cachedKatex: KatexModule | null = null;
let loadingPromise: Promise<KatexModule> | null = null;

export function getCachedKatex(): KatexModule | null {
  return cachedKatex;
}

export async function loadKatex(): Promise<KatexModule> {
  if (cachedKatex) return cachedKatex;
  if (!loadingPromise) {
    loadingPromise = Promise.all([
      import('katex'),
      import('katex/dist/katex.min.css'),
    ])
      .then(([mod]) => {
        const resolved = (mod.default ?? mod) as KatexModule;
        cachedKatex = resolved;
        return resolved;
      })
      .catch((err) => {
        loadingPromise = null;
        throw err;
      });
  }
  return loadingPromise;
}

export function renderKatexWithModule(
  katexMod: KatexModule,
  latex: string,
  displayMode: boolean
): string {
  try {
    return katexMod.renderToString(latex || '\\text{?}', {
      throwOnError: false,
      displayMode,
    });
  } catch {
    return latex;
  }
}

export function containsMathDelimiters(text: string): boolean {
  if (!text) return false;
  return /\$\$[\s\S]+?\$\$|\$[^$\n]+\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]|data-type="math-(?:inline|block)"|class="[^"]*\bkatex\b/.test(
    text
  );
}

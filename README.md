# Folio — Minimalist Rich-Text & Classroom Notes PWA

Folio is an offline-first, minimalist rich-text and study notes Progressive Web App built with **React 19**, **TypeScript**, **Vite 6**, **Tailwind CSS v4**, **TipTap v3**, **KaTeX**, **IndexedDB (`idb`)**, and **Supabase** (Auth, Postgres RLS, Realtime, Storage, and Edge Functions).

## Key Features

- **Protected Teacher & View-Only Student Modes:**
  - **Teacher Mode ("Sir Unaib"):** Authenticated via Supabase Email/Password (or SHA-256 hashed offline passcode when running without Supabase) with full create/edit/organize capabilities.
  - **Student Folder Views:** Zero-friction, view-only access to individual class folders with shareable deep links (`?folder=<id>&note=<id>`).
- **Rich Editorial & Technical Writing:**
  - `/` **Slash Command Menu** (`/h1`, `/todo`, `/math`, `/code`, `/table`, `/quote`, `/divider`).
  - Interactive **Task Checklists**, resizable images (compressed client-side to WebP and uploaded to Supabase Storage), **Lowlight** syntax-highlighted code blocks, and **KaTeX** inline (`$...$`) & block (`$$...$$`) equations.
  - Automatic **Urdu / Arabic RTL** paragraph detection and Nastaliq typography (`SmartDecorations`), updated incrementally per edited block.
  - Clean **Print / Save as PDF** paper stylesheet (`@media print`).
- **Offline-First & Incremental Real-Time Sync:**
  - Instant local persistence in IndexedDB, cross-tab sync via `BroadcastChannel`, incremental delta pulls from Supabase, Supabase Realtime push updates, and automatic `(Conflict Copy)` preservation if concurrent offline edits collide.
- **Folio AI Study Assistant:**
  - Live SSE token streaming (via Supabase Edge Function, optional session-scoped Gemini key, or zero-key fallback).
  - Highlight any text or formula and click **Ask AI** to get plain-language explanations, summaries, 5-question MCQ quizzes, or study flashcards, persisted locally per note.

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+K` / `⌘K` | Open Command Palette (search notes, `#tags`, folders, or actions) |
| `Alt+N` | Create a new note (Teacher mode) |
| `/` (at start of line) | Open Slash Command block menu |
| `Esc` | Exit distraction-free fullscreen or close dialogs |

## Setup & Development

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables (optional for offline mode, required for cloud sync):**
   Copy `.env.example` to `.env` and fill in your Supabase project credentials:
   ```env
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key
   # Optional: restrict client teacher sign-in to a specific email
   # VITE_TEACHER_EMAIL=teacher@example.com
   ```

3. **Provision Supabase Database & Storage:**
   - Run [`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL Editor. This sets up `folders`, `notes`, least-privilege RLS policies (`anon` read-only, `authenticated` full CRUD), Realtime replication, and the `note-images` Storage bucket.
   - In **Supabase Dashboard → Authentication → Users**, create your teacher account, then turn **OFF** *"Allow new users to sign up"* under **Authentication → Providers → Email**.
   - *(Optional)* Deploy the AI streaming Edge Function:
     ```bash
     supabase functions deploy ai-helper
     supabase secrets set GEMINI_API_KEY=your-gemini-key ALLOWED_ORIGINS=https://your-domain.com
     ```

4. **Run locally & verify:**
   ```bash
   npm run dev      # Start Vite dev server
   npm test         # Run Vitest unit & IndexedDB test suite
   npm run lint     # Run Oxlint checks
   npm run build    # Type-check (tsc -b) and build production PWA bundle
   ```

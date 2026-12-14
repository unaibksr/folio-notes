import type { Note, SubjectFilter } from '../types/note';

export interface SubjectCountItem {
  name: string;
  count: number;
}

export interface SubjectSummary {
  subjects: SubjectCountItem[];
  unassignedCount: number;
  hasSubjects: boolean;
}

export interface SubjectNoteGroup {
  key: string;
  label: string | null;
  notes: Note[];
}

export function computeSubjectSummary(notes: Note[]): SubjectSummary {
  const counts = new Map<string, number>();
  let unassignedCount = 0;

  for (const note of notes) {
    const subj = note.subject?.trim();
    if (subj) {
      counts.set(subj, (counts.get(subj) ?? 0) + 1);
    } else {
      unassignedCount += 1;
    }
  }

  const subjects = Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    subjects,
    unassignedCount,
    hasSubjects: subjects.length > 0,
  };
}

export function filterNotesBySubject(
  notes: Note[],
  subjectFilter: SubjectFilter
): Note[] {
  if (subjectFilter === 'all') return notes;
  if (subjectFilter === 'none') {
    return notes.filter((n) => !n.subject?.trim());
  }
  return notes.filter((n) => n.subject?.trim() === subjectFilter);
}

export function groupNotesBySubject(
  notes: Note[],
  enabled: boolean
): SubjectNoteGroup[] {
  if (!enabled || notes.length === 0) {
    return [{ key: '__all__', label: null, notes }];
  }

  const hasAnySubject = notes.some((n) => Boolean(n.subject?.trim()));
  if (!hasAnySubject) {
    return [{ key: '__all__', label: null, notes }];
  }

  const groups = new Map<string, Note[]>();
  const unassigned: Note[] = [];

  for (const note of notes) {
    const subj = note.subject?.trim();
    if (subj) {
      const bucket = groups.get(subj);
      if (bucket) {
        bucket.push(note);
      } else {
        groups.set(subj, [note]);
      }
    } else {
      unassigned.push(note);
    }
  }

  const result: SubjectNoteGroup[] = Array.from(groups.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([subj, list]) => ({
      key: `subj:${subj}`,
      label: subj,
      notes: list,
    }));

  if (unassigned.length > 0) {
    result.push({
      key: '__none__',
      label: 'No Subject',
      notes: unassigned,
    });
  }

  return result;
}

export function getKnownSubjects(notes: Note[]): string[] {
  const set = new Set<string>();
  for (const note of notes) {
    const subj = note.subject?.trim();
    if (subj) set.add(subj);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

import { describe, expect, it } from 'vitest';
import type { Note } from '../src/types/note';
import {
  computeSubjectSummary,
  filterNotesBySubject,
  getKnownSubjects,
  groupNotesBySubject,
} from '../src/utils/subjects';

function makeNote(overrides: Partial<Note> & { id: string }): Note {
  return {
    title: 'Untitled',
    content: '',
    folderId: null,
    subject: null,
    pinned: false,
    tags: [],
    wordCount: 0,
    readingTime: 0,
    updatedAt: 1000,
    synced: true,
    deleted: false,
    ...overrides,
  };
}

describe('subject organization helpers', () => {
  const sampleNotes: Note[] = [
    makeNote({ id: '1', folderId: 'stu-1', subject: 'Physics' }),
    makeNote({ id: '2', folderId: 'stu-1', subject: 'Mathematics' }),
    makeNote({ id: '3', folderId: 'stu-1', subject: 'Physics' }),
    makeNote({ id: '4', folderId: 'stu-1', subject: null }),
  ];

  it('computes sorted subject counts and unassigned count', () => {
    const summary = computeSubjectSummary(sampleNotes);
    expect(summary.hasSubjects).toBe(true);
    expect(summary.unassignedCount).toBe(1);
    expect(summary.subjects).toEqual([
      { name: 'Mathematics', count: 1 },
      { name: 'Physics', count: 2 },
    ]);
  });

  it('filters notes by subject, none, or all', () => {
    expect(filterNotesBySubject(sampleNotes, 'all')).toHaveLength(4);
    expect(filterNotesBySubject(sampleNotes, 'none').map((n) => n.id)).toEqual([
      '4',
    ]);
    expect(
      filterNotesBySubject(sampleNotes, 'Physics').map((n) => n.id)
    ).toEqual(['1', '3']);
  });

  it('groups notes alphabetically by subject with No Subject last', () => {
    const groups = groupNotesBySubject(sampleNotes, true);
    expect(groups.map((g) => g.label)).toEqual([
      'Mathematics',
      'Physics',
      'No Subject',
    ]);
    expect(groups[1].notes.map((n) => n.id)).toEqual(['1', '3']);
  });

  it('returns single unlabelled group when no notes have subjects', () => {
    const plainNotes = [
      makeNote({ id: 'a', subject: null }),
      makeNote({ id: 'b', subject: '' }),
    ];
    const groups = groupNotesBySubject(plainNotes, true);
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBeNull();
    expect(groups[0].notes).toHaveLength(2);
  });

  it('extracts unique sorted known subjects', () => {
    expect(getKnownSubjects(sampleNotes)).toEqual(['Mathematics', 'Physics']);
  });
});

import { describe, expect, it } from 'vitest';
import { filterAndOrderQuizMcqs, gradeQuizSubmission } from '../src/quiz/quiz.calculator';

describe('Quiz Calculator (Phase 5 Unit)', () => {
  const mcqs = [
    {
      id: 'mcq-1',
      authorId: 'user-a',
      authorPublicHandle: 'User A.',
      syllabusTopicTitle: 'Week 1',
      questionText: 'Q1',
      optionA: 'A1',
      optionB: 'B1',
      optionC: 'C1',
      optionD: 'D1',
      correctOption: 'A' as const,
      explanation: 'Exp 1',
    },
    {
      id: 'mcq-2',
      authorId: 'user-b',
      authorPublicHandle: 'User B.',
      syllabusTopicTitle: 'Week 2',
      questionText: 'Q2',
      optionA: 'A2',
      optionB: 'B2',
      optionC: 'C2',
      optionD: 'D2',
      correctOption: 'C' as const,
      explanation: 'Exp 2',
    },
    {
      id: 'mcq-3',
      authorId: 'user-c',
      authorPublicHandle: 'User C.',
      syllabusTopicTitle: 'Week 3',
      questionText: 'Q3',
      optionA: 'A3',
      optionB: 'B3',
      optionC: 'C3',
      optionD: 'D3',
      correctOption: 'D' as const,
      explanation: null,
    },
  ];

  it('excludes self-authored MCQs and orders deterministically per user', () => {
    const res1 = filterAndOrderQuizMcqs(mcqs, 'user-a', 'meet-1');
    const res2 = filterAndOrderQuizMcqs(mcqs, 'user-a', 'meet-1');

    expect(res1.excludedSelfAuthoredCount).toBe(1);
    expect(res1.eligible.map((m) => m.id)).not.toContain('mcq-1');
    expect(res1.eligible.map((m) => m.id)).toEqual(res2.eligible.map((m) => m.id));
  });

  it('grades valid submissions accurately and rejects self/duplicate/incomplete answers', () => {
    const { eligible } = filterAndOrderQuizMcqs(mcqs, 'user-a', 'meet-1');

    const badSelf = gradeQuizSubmission(eligible, [
      { mcqId: 'mcq-1', selectedOption: 'A' },
      { mcqId: 'mcq-2', selectedOption: 'C' },
    ]);
    expect(badSelf).toEqual({ ok: false, reason: 'SELF_OR_INELIGIBLE' });

    const badDup = gradeQuizSubmission(eligible, [
      { mcqId: 'mcq-2', selectedOption: 'C' },
      { mcqId: 'mcq-2', selectedOption: 'C' },
    ]);
    expect(badDup).toEqual({ ok: false, reason: 'DUPLICATE_MCQ' });

    const badIncomplete = gradeQuizSubmission(eligible, [
      { mcqId: 'mcq-2', selectedOption: 'C' },
    ]);
    expect(badIncomplete).toEqual({ ok: false, reason: 'INCOMPLETE_ANSWERS' });

    const graded = gradeQuizSubmission(eligible, [
      { mcqId: 'mcq-2', selectedOption: 'C' },
      { mcqId: 'mcq-3', selectedOption: 'A' },
    ]);
    expect(graded.ok).toBe(true);
    if (graded.ok) {
      expect(graded.result.totalQuestions).toBe(2);
      expect(graded.result.correctCount).toBe(1);
      expect(graded.result.scorePercent).toBe(50);
    }
  });
});

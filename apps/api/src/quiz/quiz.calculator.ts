import { createHash } from 'node:crypto';
import type { McqOption, QuizAttemptAnswerDetail } from '@restudy/shared';

export interface StoredMcqRecord {
  id: string;
  authorId: string;
  authorPublicHandle: string;
  syllabusTopicTitle: string | null;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: McqOption;
  explanation: string | null;
}

export interface QuizSubmissionAnswerInput {
  mcqId: string;
  selectedOption: McqOption;
}

export interface GradedQuizResult {
  totalQuestions: number;
  correctCount: number;
  scorePercent: number;
  details: QuizAttemptAnswerDetail[];
}

export function filterAndOrderQuizMcqs<T extends { id: string; authorId: string }>(
  mcqs: readonly T[],
  viewerUserId: string,
  meetId: string,
): { eligible: T[]; excludedSelfAuthoredCount: number } {
  const selfCount = mcqs.filter((item) => item.authorId === viewerUserId).length;
  const eligible = mcqs
    .filter((item) => item.authorId !== viewerUserId)
    .map((item) => ({
      item,
      sortKey: createHash('sha256').update(`${meetId}:${viewerUserId}:${item.id}`).digest('hex'),
    }))
    .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
    .map((entry) => entry.item);

  return {
    eligible,
    excludedSelfAuthoredCount: selfCount,
  };
}

export function gradeQuizSubmission(
  eligibleMcqs: readonly StoredMcqRecord[],
  answers: readonly QuizSubmissionAnswerInput[],
): { ok: true; result: GradedQuizResult } | { ok: false; reason: 'SELF_OR_INELIGIBLE' | 'DUPLICATE_MCQ' | 'INCOMPLETE_ANSWERS' } {
  const byId = new Map<string, StoredMcqRecord>(eligibleMcqs.map((m) => [m.id, m]));
  const seen = new Set<string>();
  const answerMap = new Map<string, McqOption>();

  for (const ans of answers) {
    if (!byId.has(ans.mcqId)) {
      return { ok: false, reason: 'SELF_OR_INELIGIBLE' };
    }
    if (seen.has(ans.mcqId)) {
      return { ok: false, reason: 'DUPLICATE_MCQ' };
    }
    seen.add(ans.mcqId);
    answerMap.set(ans.mcqId, ans.selectedOption);
  }

  if (seen.size !== eligibleMcqs.length) {
    return { ok: false, reason: 'INCOMPLETE_ANSWERS' };
  }

  let correctCount = 0;
  const details: QuizAttemptAnswerDetail[] = eligibleMcqs.map((mcq) => {
    const selectedOption = answerMap.get(mcq.id)!;
    const isCorrect = selectedOption === mcq.correctOption;
    if (isCorrect) {
      correctCount += 1;
    }
    return {
      mcqId: mcq.id,
      questionText: mcq.questionText,
      options: {
        A: mcq.optionA,
        B: mcq.optionB,
        C: mcq.optionC,
        D: mcq.optionD,
      },
      selectedOption,
      correctOption: mcq.correctOption,
      isCorrect,
      explanation: mcq.explanation,
    };
  });

  const totalQuestions = eligibleMcqs.length;
  const scorePercent =
    totalQuestions === 0 ? 0 : Math.round((correctCount / totalQuestions) * 10000) / 100;

  return {
    ok: true,
    result: {
      totalQuestions,
      correctCount,
      scorePercent,
      details,
    },
  };
}

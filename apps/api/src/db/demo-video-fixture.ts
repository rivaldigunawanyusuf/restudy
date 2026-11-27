import { inArray, notInArray } from 'drizzle-orm';
import { loadEnv } from '../config/env';
import { createDatabaseConnection } from './client';
import {
  meetChecklistItems,
  meetMcqs,
  meetParticipants,
  quizAnswers,
  studyMeets,
} from './schema';
import { seedDatabase } from './seed';

const SEEDED_MEET_IDS = [
  '00000000-0000-4000-8500-000000000001',
  '00000000-0000-4000-8500-000000000002',
  '00000000-0000-4000-8500-000000000003',
  '00000000-0000-4000-8500-000000000004',
];

const SHOWCASE_LIVE_ID = '00000000-0000-4000-8500-000000000091';
const SHOWCASE_QUIZ_ID = '00000000-0000-4000-8500-000000000092';

async function run(): Promise<void> {
  const mode = process.argv[2] || 'setup';
  const env = loadEnv();
  const { pool, db } = createDatabaseConnection(env.DATABASE_URL);

  try {
    // Clear quiz_answers referencing non-seeded meets' MCQs first (no FK cascade on mcq_id)
    const staleMeets = await db
      .select({ id: studyMeets.id })
      .from(studyMeets)
      .where(notInArray(studyMeets.id, SEEDED_MEET_IDS));
    const staleIds = staleMeets.map((m) => m.id);
    if (staleIds.length > 0) {
      const staleMcqs = await db
        .select({ id: meetMcqs.id })
        .from(meetMcqs)
        .where(inArray(meetMcqs.meetId, staleIds));
      const staleMcqIds = staleMcqs.map((q) => q.id);
      if (staleMcqIds.length > 0) {
        await db.delete(quizAnswers).where(inArray(quizAnswers.mcqId, staleMcqIds));
      }
      await db.delete(studyMeets).where(inArray(studyMeets.id, staleIds));
    }
    await seedDatabase(db);

    if (mode === 'cleanup') {
      console.log('Demo video fixture cleaned up and pristine seed restored.');
      return;
    }

    const now = Date.now();
    // 1. Live Check-In showcase meet on POD-06
    await db.insert(studyMeets).values({
      id: SHOWCASE_LIVE_ID,
      podId: '00000000-0000-4000-8100-000000000006',
      courseId: '00000000-0000-4000-8200-000000000001',
      hostId: '00000000-0000-4000-8400-000000000009',
      title: 'IF2110 Live Pod Clinic: Trees & Priority Queues',
      goalNote: 'Verify QR check-in at POD-06 and complete both syllabus topics together.',
      startTime: new Date(now + 3 * 60_000),
      endTime: new Date(now + 93 * 60_000),
      seatLimit: 4,
      comfortTags: ['SILENT_FOCUS'],
      vibePreset: 'EXAM_DRILL',
      isClubFeatured: true,
      status: 'CHECKIN_OPEN',
    });

    await db.insert(meetChecklistItems).values([
      {
        meetId: SHOWCASE_LIVE_ID,
        syllabusTopicId: '00000000-0000-4000-8300-000100000004',
        isCompleted: false,
      },
      {
        meetId: SHOWCASE_LIVE_ID,
        syllabusTopicId: '00000000-0000-4000-8300-000100000005',
        isCompleted: false,
      },
    ]);

    await db.insert(meetParticipants).values([
      {
        meetId: SHOWCASE_LIVE_ID,
        userId: '00000000-0000-4000-8400-000000000009',
        status: 'CONFIRMED',
        checkedInAt: new Date(now - 60_000),
        checkinLat: -6.8906,
        checkinLng: 107.6105,
        checkinDistanceM: 8,
      },
      {
        meetId: SHOWCASE_LIVE_ID,
        userId: '00000000-0000-4000-8400-000000000008',
        status: 'CONFIRMED',
        checkedInAt: null,
      },
    ]);

    await db.insert(meetMcqs).values({
      meetId: SHOWCASE_LIVE_ID,
      authorId: '00000000-0000-4000-8400-000000000009',
      syllabusTopicId: '00000000-0000-4000-8300-000100000005',
      questionText: 'What is the time complexity to insert an element into a binary min-heap?',
      optionA: 'O(1)',
      optionB: 'O(log n)',
      optionC: 'O(n)',
      optionD: 'O(n log n)',
      correctOption: 'B',
      explanation: 'Up-heap percolation traverses at most the tree height log2(n).',
    });

    // 2. Active Final 10-Min Quiz showcase meet on POD-07
    await db.insert(studyMeets).values({
      id: SHOWCASE_QUIZ_ID,
      podId: '00000000-0000-4000-8100-000000000007',
      courseId: '00000000-0000-4000-8200-000000000001',
      hostId: '00000000-0000-4000-8400-000000000009',
      title: 'IF2110 Final Quiz Sprint: Graph Shortest Paths',
      goalNote: 'Wrap-up 10-minute peer MCQ check and Peer Kudos awards.',
      startTime: new Date(now - 75 * 60_000),
      endTime: new Date(now + 10 * 60_000),
      seatLimit: 4,
      comfortTags: ['SILENT_FOCUS'],
      vibePreset: 'EXAM_DRILL',
      isClubFeatured: true,
      status: 'QUIZ_ACTIVE',
    });

    await db.insert(meetChecklistItems).values({
      meetId: SHOWCASE_QUIZ_ID,
      syllabusTopicId: '00000000-0000-4000-8300-000100000006',
      isCompleted: true,
      completedBy: '00000000-0000-4000-8400-000000000009',
      completedAt: new Date(now - 12 * 60_000),
    });

    await db.insert(meetParticipants).values([
      {
        meetId: SHOWCASE_QUIZ_ID,
        userId: '00000000-0000-4000-8400-000000000009',
        status: 'CONFIRMED',
        checkedInAt: new Date(now - 72 * 60_000),
      },
      {
        meetId: SHOWCASE_QUIZ_ID,
        userId: '00000000-0000-4000-8400-000000000008',
        status: 'CONFIRMED',
        checkedInAt: new Date(now - 71 * 60_000),
      },
      {
        meetId: SHOWCASE_QUIZ_ID,
        userId: '00000000-0000-4000-8400-000000000004',
        status: 'CONFIRMED',
        checkedInAt: new Date(now - 70 * 60_000),
      },
    ]);

    await db.insert(meetMcqs).values([
      {
        meetId: SHOWCASE_QUIZ_ID,
        authorId: '00000000-0000-4000-8400-000000000008',
        syllabusTopicId: '00000000-0000-4000-8300-000100000006',
        questionText: 'Self-authored Rivaldi MCQ that must be filtered out automatically.',
        optionA: 'Option 1',
        optionB: 'Option 2',
        optionC: 'Option 3',
        optionD: 'Option 4',
        correctOption: 'A',
        explanation: 'Excluded by anti-self-answer guard.',
      },
      {
        meetId: SHOWCASE_QUIZ_ID,
        authorId: '00000000-0000-4000-8400-000000000009',
        syllabusTopicId: '00000000-0000-4000-8300-000100000006',
        questionText: 'Which traversal algorithm detects connected components cleanly using a stack or recursion?',
        optionA: 'Depth-First Search (DFS)',
        optionB: 'Counting Sort',
        optionC: 'Binary Search',
        optionD: 'Huffman Coding',
        correctOption: 'A',
        explanation: 'DFS explores each reachable subgraph component recursively before backtracking.',
      },
      {
        meetId: SHOWCASE_QUIZ_ID,
        authorId: '00000000-0000-4000-8400-000000000004',
        syllabusTopicId: '00000000-0000-4000-8300-000100000006',
        questionText: 'In BFS on an unweighted graph, the first visit to vertex v guarantees what property?',
        optionA: 'Maximum degree path from source',
        optionB: 'Shortest path distance in edge count from source',
        optionC: 'Alphabetical topological rank',
        optionD: 'Eulerian cycle completion',
        correctOption: 'B',
        explanation: 'BFS explores layers in strictly non-decreasing edge distance order.',
      },
    ]);

    console.log('Demo video showcase meets provisioned cleanly.');
  } finally {
    await pool.end();
  }
}

run().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

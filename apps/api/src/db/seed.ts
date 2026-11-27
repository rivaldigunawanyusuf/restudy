import { formatWibDate, wibDateTimeToUtc } from '@restudy/shared';
import bcrypt from 'bcryptjs';
import { eq, inArray } from 'drizzle-orm';
import { loadEnv } from '../config/env';
import { createDatabaseConnection, type Database } from './client';
import {
  buildings,
  courses,
  meetChecklistItems,
  meetKudos,
  meetMcqs,
  meetParticipants,
  pods,
  quizAnswers,
  quizAttempts,
  studyMeets,
  syllabusTopics,
  telemetryEvents,
  userCourses,
  users,
} from './schema';

const BUILDING_ID = '00000000-0000-4000-8000-000000000001';

const podUuid = (n: number) => `00000000-0000-4000-8100-${String(n).padStart(12, '0')}`;
const courseUuid = (n: number) => `00000000-0000-4000-8200-${String(n).padStart(12, '0')}`;
const topicUuid = (courseIdx: number, topicIdx: number) =>
  `00000000-0000-4000-8300-${String(courseIdx).padStart(4, '0')}${String(topicIdx).padStart(8, '0')}`;
const userUuid = (n: number) => `00000000-0000-4000-8400-${String(n).padStart(12, '0')}`;
const meetUuid = (n: number) => `00000000-0000-4000-8500-${String(n).padStart(12, '0')}`;
const checklistUuid = (n: number) => `00000000-0000-4000-8600-${String(n).padStart(12, '0')}`;
const mcqUuid = (n: number) => `00000000-0000-4000-8800-${String(n).padStart(12, '0')}`;
const kudosUuid = (n: number) => `00000000-0000-4000-8900-${String(n).padStart(12, '0')}`;
const attemptUuid = (n: number) => `00000000-0000-4000-8a00-${String(n).padStart(12, '0')}`;
const telemetryUuid = (n: number) => `00000000-0000-4000-8b00-${String(n).padStart(12, '0')}`;

const COURSE_DEFINITIONS = [
  {
    code: 'IF2110',
    name: 'Algoritma & Struktur Data',
    faculty: 'STEI',
    clubName: 'Algo & Data Structures Club',
    clubBio: 'Weekly UTS drills, tree pointer whiteboard jams, and past practical clinics.',
    accentHex: '#1D4ED8',
    topics: [
      'Analisis Kompleksitas & Asimtotik',
      'Tipe Data Abstrak & List Linier',
      'Stack, Queue & Deque',
      'Pohon Biner & Binary Search Tree',
      'Heaps & Priority Queue',
      'Graf: BFS, DFS & Shortest Path',
      'Hashing & Tabel Hash',
    ],
  },
  {
    code: 'IF2120',
    name: 'Matematika Diskrit',
    faculty: 'STEI',
    clubName: 'Discrete Logic Club',
    clubBio: 'Peer-led proof workshops covering induction, modular arithmetic, and graph coloring.',
    accentHex: '#0F766E',
    topics: [
      'Logika Proposisi & Predikat',
      'Himpunan, Relasi & Fungsi',
      'Induksi Matematik & Rekursi',
      'Teori Bilangan & Aritmetika Modular',
      'Kombinatorika & Prinsip Inklusi-Eksklusi',
      'Graf Planar & Pewarnaan Graf',
      'Pohon Merentang Minimum',
    ],
  },
  {
    code: 'IF2210',
    name: 'Pemrograman Berorientasi Objek',
    faculty: 'STEI',
    clubName: 'OOP Craft Club',
    clubBio: 'Design patterns, clean SOLID abstractions, and live refactoring sessions.',
    accentHex: '#4338CA',
    topics: [
      'Enkapsulasi, Kelas & Objek',
      'Pewarisan & Polimorfisme',
      'Antarmuka & Kelas Abstrak',
      'Penanganan Eksepsi & Kontrak',
      'Generics & Koleksi Standar',
      'Prinsip SOLID & Design Patterns',
      'Pengujian Unit & Concurrency Dasar',
    ],
  },
  {
    code: 'IF2230',
    name: 'Sistem Operasi',
    faculty: 'STEI',
    clubName: 'OS Systems Club',
    clubBio: 'Kernel internals, mutex/semaphore labs, and deadlock prevention walkthroughs.',
    accentHex: '#B45309',
    topics: [
      'Arsitektur Kernel & System Calls',
      'Manajemen Proses & Thread',
      'Penjadwalan CPU',
      'Sinkronisasi, Mutex & Semaphore',
      'Deadlock: Pencegahan & Deteksi',
      'Manajemen Memori & Virtual Memory',
      'Sistem Berkas & I/O',
    ],
  },
  {
    code: 'MA1101',
    name: 'Kalkulus I',
    faculty: 'FMIPA',
    clubName: 'Calculus Sprint Club',
    clubBio: 'Guided problem sets on limits, derivatives, optimization, and integration.',
    accentHex: '#BE123C',
    topics: [
      'Sistem Bilangan Riil & Pertidaksamaan',
      'Fungsi, Limit & Kekontinuan',
      'Turunan & Aturan Rantai',
      'Aplikasi Turunan & Optimasi',
      'Integral Tak Tentu & Substitusi',
      'Integral Tentu & Teorema Dasar Kalkulus',
      'Aplikasi Integral: Luas & Volume',
    ],
  },
] as const;

const USER_ACCOUNTS: Array<{
  email: string;
  nim: string;
  fullName: string;
  role: 'STUDENT' | 'CLUB_LEADER' | 'PEER_MENTOR' | 'CAMPUS_STAFF';
  gender: 'FEMALE' | 'MALE' | 'UNSPECIFIED';
}> = [
  { email: 'nawal.alhamid@std.itb.ac.id', nim: '13523001', fullName: 'Nawal Alhamid', role: 'STUDENT', gender: 'FEMALE' },
  { email: 'hella.pratiwi@std.itb.ac.id', nim: '13523002', fullName: 'Hella Dwi Pratiwi', role: 'STUDENT', gender: 'FEMALE' },
  { email: 'alya.rahma@std.itb.ac.id', nim: '13523003', fullName: 'Alya Rahmawati', role: 'CLUB_LEADER', gender: 'FEMALE' },
  { email: 'nadia.putri@std.itb.ac.id', nim: '13523004', fullName: 'Nadia Putri Kusuma', role: 'STUDENT', gender: 'FEMALE' },
  { email: 'siti.zahra@std.itb.ac.id', nim: '13523005', fullName: 'Siti Zahra Amalia', role: 'STUDENT', gender: 'FEMALE' },
  { email: 'clara.wijaya@std.itb.ac.id', nim: '13523006', fullName: 'Clara Wijaya', role: 'STUDENT', gender: 'FEMALE' },
  { email: 'hana.kartika@std.itb.ac.id', nim: '13523007', fullName: 'Hana Kartika Sari', role: 'STUDENT', gender: 'FEMALE' },
  { email: 'rivaldi.yusuf@std.itb.ac.id', nim: '13523008', fullName: 'Rivaldi Gunawan Yusuf', role: 'STUDENT', gender: 'MALE' },
  { email: 'bagas.pratama@std.itb.ac.id', nim: '13523009', fullName: 'Bagas Pratama', role: 'CLUB_LEADER', gender: 'MALE' },
  { email: 'dimas.saputra@std.itb.ac.id', nim: '13523010', fullName: 'Dimas Adi Saputra', role: 'STUDENT', gender: 'MALE' },
  { email: 'farhan.hakim@std.itb.ac.id', nim: '13523011', fullName: 'Farhan Hakim', role: 'STUDENT', gender: 'MALE' },
  { email: 'kevin.tanaka@std.itb.ac.id', nim: '13523012', fullName: 'Kevin Tanaka', role: 'STUDENT', gender: 'MALE' },
  { email: 'rafi.maulana@std.itb.ac.id', nim: '13523013', fullName: 'Rafi Maulana', role: 'STUDENT', gender: 'MALE' },
  { email: 'ilham.fauzi@std.itb.ac.id', nim: '13523014', fullName: 'Ilham Fauzi', role: 'STUDENT', gender: 'MALE' },
  { email: 'mentor.laras@itb.ac.id', nim: '23522001', fullName: 'Larasati Dewi (Mentor)', role: 'PEER_MENTOR', gender: 'FEMALE' },
  { email: 'mentor.arya@itb.ac.id', nim: '23522002', fullName: 'Arya Seno (Mentor)', role: 'PEER_MENTOR', gender: 'MALE' },
  { email: 'staff.labtek@itb.ac.id', nim: 'STAFF001', fullName: 'Ibu Ratna (Staff Labtek V)', role: 'CAMPUS_STAFF', gender: 'FEMALE' },
  { email: 'staff.fasilitas@itb.ac.id', nim: 'STAFF002', fullName: 'Pak Hendra (Staff Sarpras)', role: 'CAMPUS_STAFF', gender: 'MALE' },
];

export async function seedDatabase(db: Database): Promise<void> {
  const defaultPasswordHash = await bcrypt.hash('Password123!', 10);

  await db
    .insert(buildings)
    .values({
      id: BUILDING_ID,
      name: 'Gedung Labtek V / Fakultas Informatika',
      latitude: -6.8906,
      longitude: 107.6105,
      checkinRadiusMeters: 150,
      openTimeWib: '09:00:00',
      closeTimeWib: '18:00:00',
    })
    .onConflictDoUpdate({
      target: buildings.id,
      set: {
        name: 'Gedung Labtek V / Fakultas Informatika',
        latitude: -6.8906,
        longitude: 107.6105,
        checkinRadiusMeters: 150,
      },
    });

  for (let i = 1; i <= 8; i += 1) {
    const col = (i - 1) % 4;
    const row = Math.floor((i - 1) / 4);
    const capacity = i <= 4 ? 4 : 6;
    const code = `POD-${String(i).padStart(2, '0')}`;

    await db
      .insert(pods)
      .values({
        id: podUuid(i),
        buildingId: BUILDING_ID,
        code,
        name: `Discussion Pod ${i}`,
        capacity,
        floorX: 20 + col * 170,
        floorY: 20 + row * 160,
        floorW: 150,
        floorH: 130,
        isMaintenance: false,
        qrSecret: `restudy-pod-${String(i).padStart(2, '0')}-hmac-secret`,
        kioskToken: `kiosk-token-pod-${String(i).padStart(2, '0')}`,
      })
      .onConflictDoUpdate({
        target: pods.code,
        set: {
          name: `Discussion Pod ${i}`,
          capacity,
          floorX: 20 + col * 170,
          floorY: 20 + row * 160,
        },
      });
  }

  for (let cIdx = 0; cIdx < COURSE_DEFINITIONS.length; cIdx += 1) {
    const courseDef = COURSE_DEFINITIONS[cIdx]!;
    const cId = courseUuid(cIdx + 1);

    await db
      .insert(courses)
      .values({
        id: cId,
        code: courseDef.code,
        name: courseDef.name,
        faculty: courseDef.faculty,
        clubName: courseDef.clubName,
        clubBio: courseDef.clubBio,
        accentHex: courseDef.accentHex,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: courses.code,
        set: {
          name: courseDef.name,
          faculty: courseDef.faculty,
          clubName: courseDef.clubName,
          clubBio: courseDef.clubBio,
          accentHex: courseDef.accentHex,
          isActive: true,
        },
      });

    for (let tIdx = 0; tIdx < courseDef.topics.length; tIdx += 1) {
      await db
        .insert(syllabusTopics)
        .values({
          id: topicUuid(cIdx + 1, tIdx + 1),
          courseId: cId,
          weekNumber: tIdx + 1,
          title: courseDef.topics[tIdx]!,
          sortOrder: tIdx + 1,
        })
        .onConflictDoUpdate({
          target: syllabusTopics.id,
          set: {
            title: courseDef.topics[tIdx]!,
            weekNumber: tIdx + 1,
            sortOrder: tIdx + 1,
          },
        });
    }
  }

  for (let uIdx = 0; uIdx < USER_ACCOUNTS.length; uIdx += 1) {
    const account = USER_ACCOUNTS[uIdx]!;
    const uId = userUuid(uIdx + 1);

    await db
      .insert(users)
      .values({
        id: uId,
        email: account.email,
        passwordHash: defaultPasswordHash,
        nim: account.nim,
        fullName: account.fullName,
        role: account.role,
        gender: account.gender,
        reliabilityScore: 100,
        consecutiveNoShows: 0,
      })
      .onConflictDoUpdate({
        target: users.email,
        set: {
          fullName: account.fullName,
          role: account.role,
          gender: account.gender,
        },
      });

    if (account.email === 'hana.kartika@std.itb.ac.id') {
      await db.delete(userCourses).where(eq(userCourses.userId, uId));
    } else if (account.role !== 'CAMPUS_STAFF') {
      const enrolledCourseIndices = [1, 2, (uIdx % 3) + 3];
      const memberRole: 'CAPTAIN' | 'MENTOR' | 'MEMBER' =
        account.role === 'CLUB_LEADER'
          ? 'CAPTAIN'
          : account.role === 'PEER_MENTOR'
            ? 'MENTOR'
            : 'MEMBER';
      for (const cNum of enrolledCourseIndices) {
        await db
          .insert(userCourses)
          .values({
            userId: uId,
            courseId: courseUuid(cNum),
            clubRole: memberRole,
          })
          .onConflictDoUpdate({
            target: [userCourses.userId, userCourses.courseId],
            set: { clubRole: memberRole },
          });
      }
    }
  }

  const tomorrowWib = formatWibDate(new Date(Date.now() + 86_400_000));

  const sampleMeets = [
    {
      id: meetUuid(1),
      podId: podUuid(1),
      courseId: courseUuid(1),
      hostId: userUuid(9),
      title: 'IF2110 Drill: Binary Search Tree & Heaps',
      goalNote: 'Solve 4 past UTS tree traversal problems together.',
      startTime: wibDateTimeToUtc(tomorrowWib, '09:30'),
      endTime: wibDateTimeToUtc(tomorrowWib, '11:00'),
      seatLimit: 4,
      comfortTags: ['SILENT_FOCUS'],
      vibePreset: 'EXAM_DRILL',
      isClubFeatured: true,
      topicIds: [topicUuid(1, 4), topicUuid(1, 5)],
      extraMembers: [
        { userId: userUuid(8), status: 'CONFIRMED' as const, waitlistPosition: null },
      ],
      mcq: {
        id: mcqUuid(1),
        topicId: topicUuid(1, 4),
        questionText: 'What is the average-case search time complexity in a balanced Binary Search Tree?',
        optionA: 'O(1)',
        optionB: 'O(log n)',
        optionC: 'O(n)',
        optionD: 'O(n log n)',
        correctOption: 'B',
        explanation: 'A balanced BST halves the search space at each tree level.',
      },
    },
    {
      id: meetUuid(2),
      podId: podUuid(2),
      courseId: courseUuid(2),
      hostId: userUuid(3),
      title: 'IF2120 Modular Arithmetic & Induction Prep',
      goalNote: 'Review Fermat theorem proofs and strong induction.',
      startTime: wibDateTimeToUtc(tomorrowWib, '11:00'),
      endTime: wibDateTimeToUtc(tomorrowWib, '13:00'),
      seatLimit: 4,
      comfortTags: ['GIRLS_ONLY'],
      vibePreset: 'CONCEPT_REVIEW',
      isClubFeatured: true,
      topicIds: [topicUuid(2, 3), topicUuid(2, 4)],
      extraMembers: [
        { userId: userUuid(1), status: 'CONFIRMED' as const, waitlistPosition: null },
        { userId: userUuid(2), status: 'CONFIRMED' as const, waitlistPosition: null },
        { userId: userUuid(4), status: 'CONFIRMED' as const, waitlistPosition: null },
        { userId: userUuid(5), status: 'WAITLISTED' as const, waitlistPosition: 1 },
      ],
      mcq: {
        id: mcqUuid(2),
        topicId: topicUuid(2, 4),
        questionText: 'If p is a prime number and gcd(a, p) = 1, what is a^(p-1) mod p?',
        optionA: '0',
        optionB: '1',
        optionC: 'p - 1',
        optionD: 'a mod p',
        correctOption: 'B',
        explanation: 'By Fermat Little Theorem, a^(p-1) is congruent to 1 modulo p.',
      },
    },
    {
      id: meetUuid(3),
      podId: podUuid(5),
      courseId: courseUuid(4),
      hostId: userUuid(15),
      title: 'IF2230 Peer-Mentor Clinic: Mutex & Deadlocks',
      goalNote: 'Walk through Banker algorithm and semaphore patterns.',
      startTime: wibDateTimeToUtc(tomorrowWib, '13:30'),
      endTime: wibDateTimeToUtc(tomorrowWib, '15:30'),
      seatLimit: 6,
      comfortTags: ['PEER_MENTOR_ASSISTED'],
      vibePreset: 'HOMEWORK_JAM',
      isClubFeatured: true,
      topicIds: [topicUuid(4, 4), topicUuid(4, 5)],
      extraMembers: [
        { userId: userUuid(3), status: 'CONFIRMED' as const, waitlistPosition: null },
        { userId: userUuid(10), status: 'CONFIRMED' as const, waitlistPosition: null },
      ],
      mcq: {
        id: mcqUuid(3),
        topicId: topicUuid(4, 5),
        questionText: 'Which of the four Coffman conditions requires a process to hold at least one resource while waiting for another?',
        optionA: 'Mutual Exclusion',
        optionB: 'Hold and Wait',
        optionC: 'No Preemption',
        optionD: 'Circular Wait',
        correctOption: 'B',
        explanation: 'Hold and Wait occurs when processes keep allocated resources while requesting more.',
      },
    },
  ];

  await db
    .delete(meetParticipants)
    .where(inArray(meetParticipants.meetId, sampleMeets.map((m) => m.id)));

  for (let mIdx = 0; mIdx < sampleMeets.length; mIdx += 1) {
    const meet = sampleMeets[mIdx]!;

    await db
      .insert(studyMeets)
      .values({
        id: meet.id,
        podId: meet.podId,
        courseId: meet.courseId,
        hostId: meet.hostId,
        title: meet.title,
        goalNote: meet.goalNote,
        startTime: meet.startTime,
        endTime: meet.endTime,
        seatLimit: meet.seatLimit,
        comfortTags: meet.comfortTags,
        vibePreset: meet.vibePreset,
        isClubFeatured: meet.isClubFeatured,
        status: 'SCHEDULED',
      })
      .onConflictDoUpdate({
        target: studyMeets.id,
        set: {
          hostId: meet.hostId,
          title: meet.title,
          goalNote: meet.goalNote,
          startTime: meet.startTime,
          endTime: meet.endTime,
          seatLimit: meet.seatLimit,
          comfortTags: meet.comfortTags,
          vibePreset: meet.vibePreset,
          isClubFeatured: meet.isClubFeatured,
          status: 'SCHEDULED',
        },
      });

    for (let tIdx = 0; tIdx < meet.topicIds.length; tIdx += 1) {
      await db
        .insert(meetChecklistItems)
        .values({
          id: checklistUuid(mIdx * 10 + tIdx + 1),
          meetId: meet.id,
          syllabusTopicId: meet.topicIds[tIdx]!,
          isCompleted: false,
        })
        .onConflictDoNothing();
    }

    await db
      .insert(meetParticipants)
      .values({
        meetId: meet.id,
        userId: meet.hostId,
        status: 'CONFIRMED',
        waitlistPosition: null,
      })
      .onConflictDoUpdate({
        target: [meetParticipants.meetId, meetParticipants.userId],
        set: { status: 'CONFIRMED', waitlistPosition: null },
      });

    for (const extra of meet.extraMembers) {
      await db
        .insert(meetParticipants)
        .values({
          meetId: meet.id,
          userId: extra.userId,
          status: extra.status,
          waitlistPosition: extra.waitlistPosition,
        })
        .onConflictDoUpdate({
          target: [meetParticipants.meetId, meetParticipants.userId],
          set: { status: extra.status, waitlistPosition: extra.waitlistPosition },
        });
    }

    await db
      .insert(meetMcqs)
      .values({
        id: meet.mcq.id,
        meetId: meet.id,
        authorId: meet.hostId,
        syllabusTopicId: meet.mcq.topicId,
        questionText: meet.mcq.questionText,
        optionA: meet.mcq.optionA,
        optionB: meet.mcq.optionB,
        optionC: meet.mcq.optionC,
        optionD: meet.mcq.optionD,
        correctOption: meet.mcq.correctOption,
        explanation: meet.mcq.explanation,
      })
      .onConflictDoNothing();
  }

  const sampleKudosRows: Array<{
    id: string;
    meetId: string;
    fromUserId: string;
    toUserId: string;
    badge: 'CLEAR_EXPLAINER' | 'GREAT_MCQ' | 'ON_TIME_HERO';
  }> = [
    { id: kudosUuid(1), meetId: meetUuid(1), fromUserId: userUuid(8), toUserId: userUuid(9), badge: 'CLEAR_EXPLAINER' },
    { id: kudosUuid(2), meetId: meetUuid(2), fromUserId: userUuid(2), toUserId: userUuid(3), badge: 'CLEAR_EXPLAINER' },
    { id: kudosUuid(3), meetId: meetUuid(2), fromUserId: userUuid(3), toUserId: userUuid(1), badge: 'GREAT_MCQ' },
    { id: kudosUuid(4), meetId: meetUuid(3), fromUserId: userUuid(10), toUserId: userUuid(15), badge: 'CLEAR_EXPLAINER' },
    { id: kudosUuid(5), meetId: meetUuid(3), fromUserId: userUuid(15), toUserId: userUuid(3), badge: 'ON_TIME_HERO' },
  ];

  for (const kRow of sampleKudosRows) {
    await db.insert(meetKudos).values(kRow).onConflictDoNothing();
  }

  // Historical completed study meet for Phase 5 Quiz Archive & Phase 6 Analytics
  const yesterdayWib = formatWibDate(new Date(Date.now() - 86_400_000));
  const historicalMeetId = meetUuid(4);
  const histStart = wibDateTimeToUtc(yesterdayWib, '13:00');
  const histEnd = wibDateTimeToUtc(yesterdayWib, '14:30');
  const histCheckinTime = new Date(histStart.getTime() + 120_000);

  await db
    .insert(studyMeets)
    .values({
      id: historicalMeetId,
      podId: podUuid(4),
      courseId: courseUuid(1),
      hostId: userUuid(9),
      title: 'IF2110 Past Clinic: Graph Traversal & Shortest Path',
      goalNote: 'Completed UTS prep session with BFS, DFS, and Dijkstra peer quiz.',
      startTime: histStart,
      endTime: histEnd,
      seatLimit: 4,
      comfortTags: ['SILENT_FOCUS'],
      vibePreset: 'EXAM_DRILL',
      isClubFeatured: true,
      status: 'COMPLETED',
    })
    .onConflictDoUpdate({
      target: studyMeets.id,
      set: {
        startTime: histStart,
        endTime: histEnd,
        status: 'COMPLETED',
      },
    });

  await db
    .insert(meetChecklistItems)
    .values({
      id: checklistUuid(41),
      meetId: historicalMeetId,
      syllabusTopicId: topicUuid(1, 6),
      isCompleted: true,
      completedBy: userUuid(9),
      completedAt: histEnd,
    })
    .onConflictDoNothing();

  for (const memberId of [userUuid(9), userUuid(8), userUuid(4)]) {
    await db
      .insert(meetParticipants)
      .values({
        meetId: historicalMeetId,
        userId: memberId,
        status: 'CONFIRMED',
        checkedInAt: histCheckinTime,
        checkinLat: -6.8906,
        checkinLng: 107.6105,
        checkinDistanceM: 12,
      })
      .onConflictDoUpdate({
        target: [meetParticipants.meetId, meetParticipants.userId],
        set: {
          status: 'CONFIRMED',
          checkedInAt: histCheckinTime,
        },
      });
  }

  const historicalMcqs = [
    {
      id: mcqUuid(4),
      meetId: historicalMeetId,
      authorId: userUuid(9),
      syllabusTopicId: topicUuid(1, 6),
      questionText: 'Which data structure guarantees O(V + E) breadth-first traversal level ordering?',
      optionA: 'Priority Queue',
      optionB: 'FIFO Queue',
      optionC: 'Recursion Stack',
      optionD: 'Disjoint Set',
      correctOption: 'B',
      explanation: 'BFS visits frontier vertices in FIFO arrival order.',
    },
    {
      id: mcqUuid(5),
      meetId: historicalMeetId,
      authorId: userUuid(8),
      syllabusTopicId: topicUuid(1, 6),
      questionText: 'Why does Dijkstra algorithm require non-negative edge weights?',
      optionA: 'Greedy settled distances cannot improve later without negative weights',
      optionB: 'Graphs with negative weights have no spanning trees',
      optionC: 'Adjacency lists cannot store negative integers',
      optionD: 'DFS always runs faster on negative weights',
      correctOption: 'A',
      explanation: 'Once a vertex is popped with minimum distance, non-negative edges keep paths monotonic.',
    },
    {
      id: mcqUuid(6),
      meetId: historicalMeetId,
      authorId: userUuid(4),
      syllabusTopicId: topicUuid(1, 7),
      questionText: 'What reduces hash collision chains under uniform simple hashing?',
      optionA: 'Keeping load factor near 10.0',
      optionB: 'Resizing table when load factor exceeds 0.75',
      optionC: 'Mapping all keys to index 0',
      optionD: 'Disabling prime table capacities',
      correctOption: 'B',
      explanation: 'Bounded load factor keeps expected chain lengths constant O(1).',
    },
  ];

  for (const hMcq of historicalMcqs) {
    await db.insert(meetMcqs).values(hMcq).onConflictDoNothing();
  }

  await db
    .insert(quizAttempts)
    .values([
      {
        id: attemptUuid(1),
        meetId: historicalMeetId,
        userId: userUuid(8),
        totalQuestions: 2,
        correctCount: 2,
        scorePercent: '100.00',
        startedAt: histEnd,
        submittedAt: histEnd,
      },
      {
        id: attemptUuid(2),
        meetId: historicalMeetId,
        userId: userUuid(4),
        totalQuestions: 2,
        correctCount: 1,
        scorePercent: '50.00',
        startedAt: histEnd,
        submittedAt: histEnd,
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(quizAnswers)
    .values([
      { attemptId: attemptUuid(1), mcqId: mcqUuid(4), selectedOption: 'B', isCorrect: true },
      { attemptId: attemptUuid(1), mcqId: mcqUuid(6), selectedOption: 'B', isCorrect: true },
      { attemptId: attemptUuid(2), mcqId: mcqUuid(4), selectedOption: 'B', isCorrect: true },
      { attemptId: attemptUuid(2), mcqId: mcqUuid(5), selectedOption: 'D', isCorrect: false },
    ])
    .onConflictDoNothing();

  await db
    .insert(meetKudos)
    .values([
      {
        id: kudosUuid(6),
        meetId: historicalMeetId,
        fromUserId: userUuid(4),
        toUserId: userUuid(8),
        badge: 'CLEAR_EXPLAINER',
      },
      {
        id: kudosUuid(7),
        meetId: historicalMeetId,
        fromUserId: userUuid(9),
        toUserId: userUuid(8),
        badge: 'GREAT_MCQ',
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(telemetryEvents)
    .values([
      {
        id: telemetryUuid(1),
        userId: userUuid(9),
        meetId: historicalMeetId,
        eventType: 'host_wizard_completed',
        durationMs: 38400,
        metadata: { courseCode: 'IF2110', vibePreset: 'EXAM_DRILL' },
      },
      {
        id: telemetryUuid(2),
        userId: userUuid(8),
        meetId: historicalMeetId,
        eventType: 'seat_claimed_mcq',
        durationMs: 24100,
        metadata: { participantStatus: 'CONFIRMED' },
      },
      {
        id: telemetryUuid(3),
        userId: userUuid(4),
        meetId: historicalMeetId,
        eventType: 'seat_claimed_mcq',
        durationMs: 29800,
        metadata: { participantStatus: 'CONFIRMED' },
      },
    ])
    .onConflictDoNothing();
}

if (require.main === module) {
  const env = loadEnv();
  const { pool, db } = createDatabaseConnection(env.DATABASE_URL);
  seedDatabase(db)
    .then(async () => {
      await pool.end();
      console.log('Seed completed successfully.');
      process.exit(0);
    })
    .catch(async (err: unknown) => {
      await pool.end();
      console.error('Seed failed:', err);
      process.exit(1);
    });
}

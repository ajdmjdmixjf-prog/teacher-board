import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  BookSummaryRecord,
  ChalkboardLessonRecord,
  ExamAttemptRecord,
  StudentProfile,
  BoardStep,
  KeyDefinition,
  ExamQuestion,
} from '../types';

function clampStr(value: string, maxLen: number, fallback = ''): string {
  const cleaned = (value ?? '').trim();
  if (!cleaned) return fallback;
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function sanitizeStep(step: BoardStep, idx: number): BoardStep {
  const allowedTypes = ['concept', 'formula', 'diagram', 'comparison', 'example', 'summary'] as const;
  const type = allowedTypes.includes(step.type) ? step.type : 'concept';
  const result: BoardStep = {
    id: clampStr(step.id || `step-${idx + 1}`, 40, `step-${idx + 1}`),
    type,
    title: clampStr(step.title, 160, `خطوة ${idx + 1}`),
    narration: clampStr(step.narration, 1800, ''),
    boardPoints: (Array.isArray(step.boardPoints) ? step.boardPoints : [])
      .slice(0, 8)
      .map((p) => clampStr(String(p), 350))
      .filter(Boolean),
  };
  if (step.formula) result.formula = clampStr(step.formula, 220);
  if (step.formulaNote) result.formulaNote = clampStr(step.formulaNote, 260);
  if (step.exampleProblem) result.exampleProblem = clampStr(step.exampleProblem, 600);
  if (Array.isArray(step.exampleSolution) && step.exampleSolution.length > 0) {
    result.exampleSolution = step.exampleSolution
      .slice(0, 8)
      .map((s) => clampStr(String(s), 300))
      .filter(Boolean);
  }
  if (Array.isArray(step.diagramNodes) && step.diagramNodes.length > 0) {
    result.diagramNodes = step.diagramNodes.slice(0, 6).map((n) => ({
      label: clampStr(n.label, 80, 'خطوة'),
      sublabel: n.sublabel ? clampStr(n.sublabel, 120) : '',
    }));
  }
  if (step.comparisonHeaders && step.comparisonHeaders.length === 2) {
    result.comparisonHeaders = [
      clampStr(step.comparisonHeaders[0], 80, 'الأول'),
      clampStr(step.comparisonHeaders[1], 80, 'الثاني'),
    ];
  }
  if (Array.isArray(step.comparisonRows) && step.comparisonRows.length > 0) {
    result.comparisonRows = step.comparisonRows.slice(0, 6).map((r) => ({
      criterion: clampStr(r.criterion, 80),
      rightValue: clampStr(r.rightValue, 160),
      leftValue: clampStr(r.leftValue, 160),
    }));
  }
  if (step.takeaway) result.takeaway = clampStr(step.takeaway, 320);
  return result;
}

function sanitizeDefinitions(defs: KeyDefinition[]): KeyDefinition[] {
  return (Array.isArray(defs) ? defs : [])
    .slice(0, 20)
    .map((d) => ({
      term: clampStr(d.term, 100),
      definition: clampStr(d.definition, 450),
    }))
    .filter((d) => d.term && d.definition);
}

function sanitizeQuestions(questions: ExamQuestion[]): ExamQuestion[] {
  return (Array.isArray(questions) ? questions : []).slice(0, 20).map((q, idx) => ({
    id: clampStr(q.id || `q-${idx + 1}`, 40, `q-${idx + 1}`),
    prompt: clampStr(q.prompt, 500, `سؤال ${idx + 1}`),
    type: q.type === 'true_false' ? 'true_false' : 'mcq',
    options: (Array.isArray(q.options) ? q.options : []).slice(0, 5).map((o) => clampStr(String(o), 240)),
    correctIndex: Number.isInteger(q.correctIndex) ? q.correctIndex : 0,
    explanation: clampStr(q.explanation, 600, ''),
    selectedIndex: typeof q.selectedIndex === 'number' ? q.selectedIndex : -1,
  }));
}

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

export async function loadStudentProfile(uid: string): Promise<StudentProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      uid: String(data.uid),
      displayName: String(data.displayName),
      selectedGrade: String(data.selectedGrade),
      selectedSubject: String(data.selectedSubject),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveStudentProfile(
  uid: string,
  displayName: string,
  selectedGrade: string,
  selectedSubject: string,
  exists: boolean
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const payload = {
      uid: clampStr(uid, 128),
      displayName: clampStr(displayName, 100, 'طالب'),
      selectedGrade: clampStr(selectedGrade, 60, 'الصف الثالث الثانوي'),
      selectedSubject: clampStr(selectedSubject, 60, 'الفيزياء'),
      updatedAt: serverTimestamp(),
    };
    if (exists) {
      await setDoc(ref, { ...payload }, { merge: true });
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listBooks(uid: string): Promise<BookSummaryRecord[]> {
  const path = 'books';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId),
        title: String(data.title),
        grade: String(data.grade),
        subject: String(data.subject),
        sourceType: data.sourceType === 'pdf' || data.sourceType === 'image' ? data.sourceType : 'text',
        fileName: String(data.fileName ?? ''),
        summary: String(data.summary ?? ''),
        keyPoints: Array.isArray(data.keyPoints) ? data.keyPoints.map(String) : [],
        definitions: Array.isArray(data.definitions) ? (data.definitions as KeyDefinition[]) : [],
        lessonSteps: Array.isArray(data.lessonSteps) ? (data.lessonSteps as BoardStep[]) : [],
        createdAtMs: tsToMs(data.createdAt),
      };
    });
  } catch (error) {
    // Fallback without orderBy in case composite index is still building
    try {
      const fallbackQ = query(collection(db, path), where('ownerId', '==', uid), limit(30));
      const snap = await getDocs(fallbackQ);
      return snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId),
            title: String(data.title),
            grade: String(data.grade),
            subject: String(data.subject),
            sourceType: (data.sourceType === 'pdf' || data.sourceType === 'image' ? data.sourceType : 'text') as 'pdf' | 'image' | 'text',
            fileName: String(data.fileName ?? ''),
            summary: String(data.summary ?? ''),
            keyPoints: Array.isArray(data.keyPoints) ? data.keyPoints.map(String) : [],
            definitions: Array.isArray(data.definitions) ? (data.definitions as KeyDefinition[]) : [],
            lessonSteps: Array.isArray(data.lessonSteps) ? (data.lessonSteps as BoardStep[]) : [],
            createdAtMs: tsToMs(data.createdAt),
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, path);
    }
  }
}

export async function createBookSummary(
  uid: string,
  book: Omit<BookSummaryRecord, 'id' | 'ownerId' | 'createdAtMs'>
): Promise<BookSummaryRecord> {
  const id = makeDocId('book');
  const path = `books/${id}`;
  const cleanPoints = (Array.isArray(book.keyPoints) ? book.keyPoints : [])
    .slice(0, 20)
    .map((p) => clampStr(String(p), 550))
    .filter(Boolean);
  const cleanDefs = sanitizeDefinitions(book.definitions);
  const cleanSteps = (Array.isArray(book.lessonSteps) ? book.lessonSteps : [])
    .slice(0, 12)
    .map(sanitizeStep);

  const payload = {
    ownerId: clampStr(uid, 128),
    title: clampStr(book.title, 160, 'ملخص كتاب'),
    grade: clampStr(book.grade, 60, 'الصف الثالث الثانوي'),
    subject: clampStr(book.subject, 60, 'عام'),
    sourceType: book.sourceType,
    fileName: clampStr(book.fileName, 160, 'text.txt'),
    summary: clampStr(book.summary, 12000, 'ملخص الدرس'),
    keyPoints: cleanPoints,
    definitions: cleanDefs,
    lessonSteps: cleanSteps,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'books', id), payload);
    return {
      id,
      ownerId: payload.ownerId,
      title: payload.title,
      grade: payload.grade,
      subject: payload.subject,
      sourceType: payload.sourceType,
      fileName: payload.fileName,
      summary: payload.summary,
      keyPoints: payload.keyPoints,
      definitions: payload.definitions,
      lessonSteps: payload.lessonSteps,
      createdAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeBookSummary(id: string): Promise<void> {
  const path = `books/${id}`;
  try {
    await deleteDoc(doc(db, 'books', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listLessons(uid: string): Promise<ChalkboardLessonRecord[]> {
  const path = 'lessons';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId),
          title: String(data.title),
          grade: String(data.grade),
          subject: String(data.subject),
          topic: String(data.topic ?? ''),
          bookId: String(data.bookId ?? ''),
          steps: Array.isArray(data.steps) ? (data.steps as BoardStep[]) : [],
          createdAtMs: tsToMs(data.createdAt),
        };
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createChalkboardLesson(
  uid: string,
  lesson: Omit<ChalkboardLessonRecord, 'id' | 'ownerId' | 'createdAtMs'>
): Promise<ChalkboardLessonRecord> {
  const id = makeDocId('lesson');
  const path = `lessons/${id}`;
  const cleanSteps = (Array.isArray(lesson.steps) ? lesson.steps : [])
    .slice(0, 16)
    .map(sanitizeStep);

  const payload = {
    ownerId: clampStr(uid, 128),
    title: clampStr(lesson.title, 160, 'درس سبورة'),
    grade: clampStr(lesson.grade, 60, 'الصف الثالث الثانوي'),
    subject: clampStr(lesson.subject, 60, 'عام'),
    topic: clampStr(lesson.topic, 200, lesson.title),
    bookId: clampStr(lesson.bookId, 128, ''),
    steps: cleanSteps,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'lessons', id), payload);
    return {
      id,
      ownerId: payload.ownerId,
      title: payload.title,
      grade: payload.grade,
      subject: payload.subject,
      topic: payload.topic,
      bookId: payload.bookId,
      steps: payload.steps,
      createdAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeLesson(id: string): Promise<void> {
  const path = `lessons/${id}`;
  try {
    await deleteDoc(doc(db, 'lessons', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listExamAttempts(uid: string): Promise<ExamAttemptRecord[]> {
  const path = 'examAttempts';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId),
          title: String(data.title),
          grade: String(data.grade),
          subject: String(data.subject),
          difficulty: (
            ['foundation', 'easy', 'medium', 'hard', 'expert', 'olympiad'].includes(String(data.difficulty))
              ? String(data.difficulty)
              : 'medium'
          ) as ExamAttemptRecord['difficulty'],
          totalQuestions: Number(data.totalQuestions ?? 0),
          correctCount: Number(data.correctCount ?? 0),
          scorePercent: Number(data.scorePercent ?? 0),
          durationSeconds: Number(data.durationSeconds ?? 0),
          questions: Array.isArray(data.questions) ? (data.questions as ExamQuestion[]) : [],
          createdAtMs: tsToMs(data.createdAt),
        };
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createExamAttempt(
  uid: string,
  attempt: Omit<ExamAttemptRecord, 'id' | 'ownerId' | 'createdAtMs'>
): Promise<ExamAttemptRecord> {
  const id = makeDocId('exam');
  const path = `examAttempts/${id}`;
  const cleanQuestions = sanitizeQuestions(attempt.questions);
  const totalQuestions = Math.max(1, Math.min(30, cleanQuestions.length));
  const correctCount = Math.max(0, Math.min(totalQuestions, Math.round(attempt.correctCount)));
  const scorePercent = Math.max(0, Math.min(100, Math.round((correctCount / totalQuestions) * 100)));
  const durationSeconds = Math.max(0, Math.min(7200, Math.round(attempt.durationSeconds)));

  const payload = {
    ownerId: clampStr(uid, 128),
    title: clampStr(attempt.title, 160, 'امتحان تقييمي'),
    grade: clampStr(attempt.grade, 60, 'الصف الثالث الثانوي'),
    subject: clampStr(attempt.subject, 60, 'عام'),
    difficulty: attempt.difficulty,
    totalQuestions,
    correctCount,
    scorePercent,
    durationSeconds,
    questions: cleanQuestions,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'examAttempts', id), payload);
    return {
      id,
      ownerId: payload.ownerId,
      title: payload.title,
      grade: payload.grade,
      subject: payload.subject,
      difficulty: payload.difficulty,
      totalQuestions: payload.totalQuestions,
      correctCount: payload.correctCount,
      scorePercent: payload.scorePercent,
      durationSeconds: payload.durationSeconds,
      questions: payload.questions,
      createdAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeExamAttempt(id: string): Promise<void> {
  const path = `examAttempts/${id}`;
  try {
    await deleteDoc(doc(db, 'examAttempts', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

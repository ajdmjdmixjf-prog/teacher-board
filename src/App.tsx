import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  signInWithGoogle,
  signOutUser,
  testFirestoreConnection,
} from './lib/firebase';
import {
  loadStudentProfile,
  saveStudentProfile,
  listBooks,
  createBookSummary,
  removeBookSummary,
  listLessons,
  createChalkboardLesson,
  removeLesson,
  listExamAttempts,
  createExamAttempt,
  removeExamAttempt,
} from './lib/storage';
import type {
  AppView,
  BoardStep,
  BookSummaryRecord,
  ChalkboardLessonRecord,
  ExamAttemptRecord,
  ExamQuestion,
} from './types';
import { INITIAL_STARTER_LESSON } from './data/curriculum';
import { StudyContextBar } from './components/StudyContextBar';
import { ChalkboardView } from './components/ChalkboardView';
import { BookUploadView } from './components/BookUploadView';
import { ExamsView, type ExamSeedRequest } from './components/ExamsView';
import { LibraryView } from './components/LibraryView';
import { ErrorBoundary } from './components/ErrorBoundary';

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'board', label: 'سبورة الشرح' },
  { id: 'upload', label: 'ارفع الكتاب' },
  { id: 'exams', label: 'الامتحانات' },
  { id: 'library', label: 'مكتبتي' },
];

export default function App() {
  const [view, setView] = useState<AppView>('board');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileExists, setProfileExists] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Active academic year & subject context
  const [grade, setGrade] = useState<string>(() => {
    try {
      return localStorage.getItem('sabbora_grade') || INITIAL_STARTER_LESSON.grade;
    } catch {
      return INITIAL_STARTER_LESSON.grade;
    }
  });
  const [subject, setSubject] = useState<string>(() => {
    try {
      return localStorage.getItem('sabbora_subject') || INITIAL_STARTER_LESSON.subject;
    } catch {
      return INITIAL_STARTER_LESSON.subject;
    }
  });

  // Active chalkboard lesson
  const [activeLesson, setActiveLesson] = useState<ChalkboardLessonRecord>({
    id: 'starter_ohm_law',
    title: INITIAL_STARTER_LESSON.title,
    grade: INITIAL_STARTER_LESSON.grade,
    subject: INITIAL_STARTER_LESSON.subject,
    topic: INITIAL_STARTER_LESSON.topic,
    bookId: '',
    steps: INITIAL_STARTER_LESSON.steps,
    createdAtMs: Date.now(),
  });

  // Library state (synced with Firestore when signed in)
  const [books, setBooks] = useState<BookSummaryRecord[]>([]);
  const [lessons, setLessons] = useState<ChalkboardLessonRecord[]>([]);
  const [examAttempts, setExamAttempts] = useState<ExamAttemptRecord[]>([]);
  const [examSeedRequest, setExamSeedRequest] = useState<ExamSeedRequest | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3200);
  };

  // Startup connection check & auth listener
  useEffect(() => {
    void testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Load user's saved library when signed in
  useEffect(() => {
    if (!authReady || !user) {
      setProfileExists(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const [prof, savedBooks, savedLessons, savedAttempts] = await Promise.all([
          loadStudentProfile(user.uid),
          listBooks(user.uid),
          listLessons(user.uid),
          listExamAttempts(user.uid),
        ]);
        if (cancelled) return;
        if (prof) {
          setProfileExists(true);
          setGrade(prof.selectedGrade);
          setSubject(prof.selectedSubject);
        } else {
          setProfileExists(false);
        }
        setBooks(savedBooks);
        setLessons(savedLessons);
        setExamAttempts(savedAttempts);
      } catch (err) {
        console.error('Failed loading student data:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, user?.uid]);

  // Persist grade & subject locally and in Firestore when signed in
  const handleGradeChange = (nextGrade: string) => {
    setGrade(nextGrade);
    try {
      localStorage.setItem('sabbora_grade', nextGrade);
    } catch {
      // ignore storage errors
    }
    if (user) {
      void saveStudentProfile(
        user.uid,
        user.displayName || 'طالب',
        nextGrade,
        subject,
        profileExists
      ).then(() => setProfileExists(true));
    }
  };

  const handleSubjectChange = (nextSubject: string) => {
    setSubject(nextSubject);
    try {
      localStorage.setItem('sabbora_subject', nextSubject);
    } catch {
      // ignore storage errors
    }
    if (user) {
      void saveStudentProfile(
        user.uid,
        user.displayName || 'طالب',
        grade,
        nextSubject,
        profileExists
      ).then(() => setProfileExists(true));
    }
  };

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
      showToast('تم تسجيل الدخول بنجاح');
    } catch (err) {
      console.error('Sign-in failed:', err);
      showToast('تعذر تسجيل الدخول، حاول مرة أخرى');
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutUser();
      setBooks([]);
      setLessons([]);
      setExamAttempts([]);
      showToast('تم تسجيل الخروج');
    } catch (err) {
      console.error('Sign-out failed:', err);
    }
  };

  const handleSaveLesson = async (lesson: ChalkboardLessonRecord): Promise<boolean> => {
    if (user) {
      try {
        const saved = await createChalkboardLesson(user.uid, {
          title: lesson.title,
          grade: lesson.grade,
          subject: lesson.subject,
          topic: lesson.topic,
          bookId: lesson.bookId,
          steps: lesson.steps,
        });
        setLessons((prev) => [saved, ...prev.filter((l) => l.id !== saved.id)]);
        showToast('تم حفظ الدرس في مكتبتك');
        return true;
      } catch (err) {
        console.error(err);
        showToast('تعذر حفظ الدرس، تأكد من تسجيل الدخول');
        return false;
      }
    }
    setLessons((prev) => [lesson, ...prev.filter((l) => l.id !== lesson.id)]);
    showToast('تم حفظ الدرس لهذه الجلسة — سجّل الدخول للحفظ الدائم');
    return true;
  };

  const handleBookCreated = async (book: BookSummaryRecord) => {
    if (user) {
      try {
        const saved = await createBookSummary(user.uid, {
          title: book.title,
          grade: book.grade,
          subject: book.subject,
          sourceType: book.sourceType,
          fileName: book.fileName,
          summary: book.summary,
          keyPoints: book.keyPoints,
          definitions: book.definitions,
          lessonSteps: book.lessonSteps,
        });
        setBooks((prev) => [saved, ...prev]);
        showToast('تم تلخيص الكتاب وحفظه في مكتبتك');
        return;
      } catch (err) {
        console.error(err);
        showToast('تم التلخيص محلياً فقط');
      }
    }
    setBooks((prev) => [book, ...prev]);
    showToast('تم تلخيص الكتاب بنجاح — جاهز للشرح على السبورة');
  };

  const handleExamCompleted = async (attempt: ExamAttemptRecord) => {
    if (user) {
      try {
        const saved = await createExamAttempt(user.uid, {
          title: attempt.title,
          grade: attempt.grade,
          subject: attempt.subject,
          difficulty: attempt.difficulty,
          totalQuestions: attempt.totalQuestions,
          correctCount: attempt.correctCount,
          scorePercent: attempt.scorePercent,
          durationSeconds: attempt.durationSeconds,
          questions: attempt.questions,
        });
        setExamAttempts((prev) => [saved, ...prev]);
        showToast('تم حفظ نتيجة الامتحان في مكتبتك');
        return;
      } catch (err) {
        console.error(err);
      }
    }
    setExamAttempts((prev) => [attempt, ...prev]);
  };

  const handleOpenBookOnBoard = (book: BookSummaryRecord) => {
    setGrade(book.grade);
    setSubject(book.subject);
    setActiveLesson({
      id: `lesson_book_${book.id}`,
      title: book.title,
      grade: book.grade,
      subject: book.subject,
      topic: book.title,
      bookId: book.id,
      steps:
        book.lessonSteps.length > 0
          ? book.lessonSteps
          : [
              {
                id: 'sum-1',
                type: 'summary',
                title: book.title,
                narration: book.summary.slice(0, 600),
                boardPoints: book.keyPoints.slice(0, 5),
              },
            ],
      createdAtMs: Date.now(),
    });
    setView('board');
  };

  const handleStartExamFromLesson = (lesson: ChalkboardLessonRecord) => {
    setGrade(lesson.grade);
    setSubject(lesson.subject);
    setExamSeedRequest({
      id: `seed_lesson_${Date.now()}`,
      grade: lesson.grade,
      subject: lesson.subject,
      topic: lesson.title,
      bookSummary: lesson.steps.map((s) => `${s.title}: ${s.boardPoints.join(' ')}`).join('\n'),
    });
    setView('exams');
  };

  const handleStartExamFromBook = (book: BookSummaryRecord) => {
    setGrade(book.grade);
    setSubject(book.subject);
    setExamSeedRequest({
      id: `seed_book_${Date.now()}`,
      grade: book.grade,
      subject: book.subject,
      topic: book.title,
      bookSummary: `${book.summary}\n${book.keyPoints.join('\n')}`,
    });
    setView('exams');
  };

  const handleExplainQuestionOnBoard = async (
    q: ExamQuestion,
    examTitle: string,
    qGrade: string,
    qSubject: string
  ) => {
    try {
      const res = await fetch('/api/tutor/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grade: qGrade,
          subject: qSubject,
          lessonTitle: examTitle,
          currentStepTitle: 'مراجعة سؤال امتحان',
          question: `اشرح لي هذا السؤال ولماذا الإجابة الصحيحة هي "${q.options[q.correctIndex]}": ${q.prompt}`,
        }),
      });
      const data = await res.json();
      if (res.ok && data?.step) {
        const step = data.step as BoardStep;
        setGrade(qGrade);
        setSubject(qSubject);
        setActiveLesson({
          id: `review_q_${Date.now()}`,
          title: `شرح سؤال: ${q.prompt.slice(0, 60)}`,
          grade: qGrade,
          subject: qSubject,
          topic: q.prompt,
          bookId: '',
          steps: [step],
          createdAtMs: Date.now(),
        });
        setView('board');
        return;
      }
    } catch {
      // Fallback to direct step from existing exam explanation
    }

    setGrade(qGrade);
    setSubject(qSubject);
    setActiveLesson({
      id: `review_q_${Date.now()}`,
      title: `مراجعة سؤال من ${examTitle}`,
      grade: qGrade,
      subject: qSubject,
      topic: q.prompt,
      bookId: '',
      steps: [
        {
          id: 'rev-1',
          type: 'example',
          title: 'شرح إجابة السؤال',
          narration: `${q.prompt}. الإجابة الصحيحة هي ${q.options[q.correctIndex]}. ${q.explanation}`,
          exampleProblem: q.prompt,
          exampleSolution: [
            `الإجابة الصحيحة: ${q.options[q.correctIndex]}`,
            q.explanation,
          ],
          boardPoints: [q.explanation],
        },
      ],
      createdAtMs: Date.now(),
    });
    setView('board');
  };

  const handleDeleteBook = async (id: string) => {
    setBooks((prev) => prev.filter((b) => b.id !== id));
    if (user) {
      try {
        await removeBookSummary(id);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleDeleteLesson = async (id: string) => {
    setLessons((prev) => prev.filter((l) => l.id !== id));
    if (user) {
      try {
        await removeLesson(id);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleDeleteAttempt = async (id: string) => {
    setExamAttempts((prev) => prev.filter((a) => a.id !== id));
    if (user) {
      try {
        await removeExamAttempt(id);
      } catch (err) {
        console.error(err);
      }
    }
  };

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#F6F7F5] text-[#14201C] flex flex-col">
        {/* Strict 3-Zone Top Bar Contract */}
        <header className="sticky top-0 z-40 bg-[#F6F7F5]/95 backdrop-blur-sm border-b border-[#E2E5E1]">
          <div className="max-w-[1280px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
            {/* Zone 1: Single wordmark */}
            <button
              type="button"
              onClick={() => setView('board')}
              className="font-display text-2xl font-bold tracking-tight text-[#0F5A42] whitespace-nowrap shrink-0 cursor-pointer"
            >
              سبّورة
            </button>

            {/* Zone 2: 4 clean single-line text nav links */}
            <nav
              aria-label="التنقل الرئيسي"
              className="hidden md:flex items-center gap-7 text-sm font-medium text-[#55635D]"
            >
              {NAV_ITEMS.map((item) => {
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setView(item.id)}
                    className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'text-[#0F5A42] border-[#0F5A42] font-semibold'
                        : 'border-transparent hover:text-[#14201C]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            {/* Zone 3: 1 primary action */}
            <div className="flex items-center shrink-0">
              {user ? (
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="px-4 py-2 text-xs font-medium text-[#14201C] bg-white border border-[#E2E5E1] rounded-lg hover:bg-[#ECEFEA] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  تسجيل الخروج
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSignIn()}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#0F5A42] rounded-lg hover:bg-[#0B4533] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  تسجيل الدخول
                </button>
              )}
            </div>
          </div>

          {/* Mobile compact nav row */}
          <div className="md:hidden border-t border-[#E2E5E1] px-4 py-2 flex items-center justify-around gap-2 overflow-x-auto">
            {NAV_ITEMS.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  className={`px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active ? 'text-[#0F5A42] font-semibold underline underline-offset-4' : 'text-[#55635D]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </header>

        {/* Main Workspace Container */}
        <main className="flex-1 max-w-[1280px] w-full mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-6">
          {view === 'board' && (
            <>
              <StudyContextBar
                grade={grade}
                subject={subject}
                onGradeChange={handleGradeChange}
                onSubjectChange={handleSubjectChange}
              />
              <ChalkboardView
                grade={grade}
                subject={subject}
                lesson={activeLesson}
                onLessonUpdate={(next) => setActiveLesson(next)}
                onSaveLesson={handleSaveLesson}
                onStartExamFromLesson={handleStartExamFromLesson}
                isSignedIn={Boolean(user)}
              />
            </>
          )}

          {view === 'upload' && (
            <BookUploadView
              grade={grade}
              subject={subject}
              onGradeChange={handleGradeChange}
              onSubjectChange={handleSubjectChange}
              onBookCreated={handleBookCreated}
              onOpenLessonFromBook={(lesson) => {
                setActiveLesson(lesson);
                setView('board');
              }}
              onStartExamFromBook={handleStartExamFromBook}
              latestBook={books[0] ?? null}
            />
          )}

          {view === 'exams' && (
            <ExamsView
              grade={grade}
              subject={subject}
              onGradeChange={handleGradeChange}
              onSubjectChange={handleSubjectChange}
              books={books}
              seedRequest={examSeedRequest}
              onClearSeedRequest={() => setExamSeedRequest(null)}
              onExamCompleted={handleExamCompleted}
              onExplainQuestionOnBoard={handleExplainQuestionOnBoard}
            />
          )}

          {view === 'library' && (
            <LibraryView
              isSignedIn={Boolean(user)}
              onSignIn={() => void handleSignIn()}
              books={books}
              lessons={lessons}
              examAttempts={examAttempts}
              onOpenBookOnBoard={handleOpenBookOnBoard}
              onStartExamFromBook={handleStartExamFromBook}
              onDeleteBook={(id) => void handleDeleteBook(id)}
              onOpenLesson={(lesson) => {
                setGrade(lesson.grade);
                setSubject(lesson.subject);
                setActiveLesson(lesson);
                setView('board');
              }}
              onDeleteLesson={(id) => void handleDeleteLesson(id)}
              onDeleteAttempt={(id) => void handleDeleteAttempt(id)}
            />
          )}
        </main>

        {/* Quiet Footer */}
        <footer className="border-t border-[#E2E5E1] py-6 px-5 sm:px-8 text-xs text-[#6B7973]">
          <div className="max-w-[1280px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
            <span>سبّورة — منصة المذاكرة التفاعلية بالصوت والصورة</span>
            <span>{grade} · {subject}</span>
          </div>
        </footer>

        {/* Transient Toast Feedback */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 start-5 z-50 bg-[#14201C] text-white text-sm px-4 py-2.5 rounded-lg shadow-lg"
          >
            {toast}
          </div>
        )}
      </div>
    </ErrorBoundary>
  );
}

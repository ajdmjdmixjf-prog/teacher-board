import React, { useEffect, useState } from 'react';
import {
  Clock,
  Check,
  X,
  Loader2,
  Presentation,
  RotateCcw,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';
import type {
  BookSummaryRecord,
  ExamAttemptRecord,
  ExamDifficulty,
  ExamQuestion,
} from '../types';
import { GRADE_OPTIONS, getSubjectsForGrade } from '../data/curriculum';

export interface ExamSeedRequest {
  id: string;
  grade: string;
  subject: string;
  topic: string;
  bookSummary?: string;
}

interface ExamsViewProps {
  grade: string;
  subject: string;
  onGradeChange: (g: string) => void;
  onSubjectChange: (s: string) => void;
  books: BookSummaryRecord[];
  seedRequest: ExamSeedRequest | null;
  onClearSeedRequest: () => void;
  onExamCompleted: (attempt: ExamAttemptRecord) => Promise<void>;
  onExplainQuestionOnBoard: (q: ExamQuestion, examTitle: string, grade: string, subject: string) => Promise<void>;
}

const DIFF_LABELS: Record<ExamDifficulty, string> = {
  foundation: 'تأسيسي',
  easy: 'سهل',
  medium: 'متوسط',
  hard: 'متقدم',
  expert: 'فائق',
  olympiad: 'تحدي الأوائل',
};

const DIFF_OPTIONS: Array<{ id: ExamDifficulty; label: string; hint: string }> = [
  { id: 'foundation', label: 'تأسيسي', hint: 'تعريفات ومفاهيم البداية' },
  { id: 'easy', label: 'سهل', hint: 'أسئلة مباشرة للاستيعاب' },
  { id: 'medium', label: 'متوسط', hint: 'مطابق للامتحان المدرسي' },
  { id: 'hard', label: 'متقدم', hint: 'تطبيق وربط بين الأفكار' },
  { id: 'expert', label: 'فائق', hint: 'مستويات تفكير عليا' },
  { id: 'olympiad', label: 'تحدي الأوائل', hint: 'أفكار عميقة وغير تقليدية' },
];

const OPTION_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ'];

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ExamsView({
  grade,
  subject,
  onGradeChange,
  onSubjectChange,
  books,
  seedRequest,
  onClearSeedRequest,
  onExamCompleted,
  onExplainQuestionOnBoard,
}: ExamsViewProps) {
  const [phase, setPhase] = useState<'setup' | 'running' | 'results'>('setup');
  const [sourceMode, setSourceMode] = useState<'topic' | 'book'>('topic');
  const [selectedBookId, setSelectedBookId] = useState<string>('');
  const [topic, setTopic] = useState('');
  const [difficulty, setDifficulty] = useState<ExamDifficulty>('medium');
  const [questionCount, setQuestionCount] = useState<number>(6);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Active exam state
  const [examTitle, setExamTitle] = useState('');
  const [examGrade, setExamGrade] = useState(grade);
  const [examSubject, setExamSubject] = useState(subject);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [resultRecord, setResultRecord] = useState<ExamAttemptRecord | null>(null);
  const [explainingId, setExplainingId] = useState<string | null>(null);

  const subjects = getSubjectsForGrade(grade);

  // Timer tick while exam is active
  useEffect(() => {
    if (phase !== 'running') return;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  // Handle seed request arriving from Chalkboard or Book Upload
  useEffect(() => {
    if (!seedRequest) return;
    setTopic(seedRequest.topic);
    if (seedRequest.bookSummary) {
      void startExam({
        g: seedRequest.grade,
        s: seedRequest.subject,
        t: seedRequest.topic,
        bSummary: seedRequest.bookSummary,
      });
    } else {
      void startExam({
        g: seedRequest.grade,
        s: seedRequest.subject,
        t: seedRequest.topic,
      });
    }
    onClearSeedRequest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedRequest?.id]);

  const startExam = async (override?: { g: string; s: string; t: string; bSummary?: string }) => {
    setError(null);
    setGenerating(true);

    const targetGrade = override?.g ?? grade;
    const targetSubject = override?.s ?? subject;
    let targetTopic = override?.t ?? topic.trim();
    let bookSummary = override?.bSummary ?? '';

    if (!override && sourceMode === 'book') {
      const book = books.find((b) => b.id === selectedBookId) ?? books[0];
      if (!book) {
        setGenerating(false);
        setError('لم ترفع أي كتاب بعد. بدّل إلى خيار "موضوع من المادة" أو ارفع كتاباً أولاً.');
        return;
      }
      targetTopic = book.title;
      bookSummary = `${book.summary}\n${book.keyPoints.join('\n')}`;
    }

    try {
      const res = await fetch('/api/exams/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grade: targetGrade,
          subject: targetSubject,
          topic: targetTopic,
          bookSummary,
          difficulty,
          count: questionCount,
        }),
      });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data?.questions) || data.questions.length === 0) {
        throw new Error(data?.error || 'تعذر تجهيز أسئلة الامتحان.');
      }
      setExamTitle(data.title || `امتحان ${targetSubject}`);
      setExamGrade(targetGrade);
      setExamSubject(targetSubject);
      setQuestions(data.questions as ExamQuestion[]);
      setAnswers({});
      setCurrentIdx(0);
      setElapsedSeconds(0);
      setResultRecord(null);
      setPhase('running');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الامتحان حالياً.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSubmitExam = async () => {
    let correctCount = 0;
    const graded: ExamQuestion[] = questions.map((q) => {
      const selected = typeof answers[q.id] === 'number' ? answers[q.id] : -1;
      if (selected === q.correctIndex) correctCount += 1;
      return { ...q, selectedIndex: selected };
    });

    const total = Math.max(1, graded.length);
    const attempt: ExamAttemptRecord = {
      id: `exam_${Date.now()}`,
      title: examTitle,
      grade: examGrade,
      subject: examSubject,
      difficulty,
      totalQuestions: total,
      correctCount,
      scorePercent: Math.round((correctCount / total) * 100),
      durationSeconds: elapsedSeconds,
      questions: graded,
      createdAtMs: Date.now(),
    };

    setResultRecord(attempt);
    setPhase('results');
    await onExamCompleted(attempt);
  };

  const handleExplainClick = async (q: ExamQuestion) => {
    setExplainingId(q.id);
    try {
      await onExplainQuestionOnBoard(q, examTitle, examGrade, examSubject);
    } finally {
      setExplainingId(null);
    }
  };

  const answeredCount = Object.keys(answers).length;
  const activeQuestion = questions[currentIdx];

  if (phase === 'running' && activeQuestion) {
    const progressPct = Math.round(((currentIdx + 1) / questions.length) * 100);
    return (
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="bg-white border border-[#E2E5E1] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs text-[#55635D]">
              {examGrade} <span aria-hidden="true">·</span> {examSubject} <span aria-hidden="true">·</span> {DIFF_LABELS[difficulty]}
            </div>
            <h2 className="font-display text-xl font-bold text-[#14201C] mt-0.5">{examTitle}</h2>
          </div>

          <div className="flex items-center gap-4 text-sm font-mono tabular-nums">
            <span className="text-[#55635D]">
              السؤال {currentIdx + 1} / {questions.length}
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#0F5A42] font-medium">
              <Clock className="w-4 h-4" aria-hidden="true" />
              {formatTimer(elapsedSeconds)}
            </span>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="w-full h-1.5 bg-[#E2E5E1] rounded-full overflow-hidden">
          <div
            className="h-full bg-[#0F5A42] transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Question Card */}
        <div className="bg-white border border-[#E2E5E1] rounded-xl p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="text-xs text-[#6B7973]">
              {activeQuestion.type === 'true_false' ? 'صح أم خطأ' : 'اختيار من متعدد'}
            </div>
            <h3 className="font-display text-xl font-bold text-[#14201C] leading-relaxed">
              {activeQuestion.prompt}
            </h3>
          </div>

          <div className="space-y-3">
            {activeQuestion.options.map((opt, idx) => {
              const selected = answers[activeQuestion.id] === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setAnswers((prev) => ({ ...prev, [activeQuestion.id]: idx }))}
                  className={`w-full text-right px-4 py-3.5 rounded-xl border transition-colors flex items-center gap-3.5 cursor-pointer ${
                    selected
                      ? 'bg-[#EEF4F1] border-[#0F5A42] text-[#0B3B2B]'
                      : 'bg-[#F8FAF8] border-[#E2E5E1] text-[#14201C] hover:border-[#9EB2A9]'
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-md flex items-center justify-center text-xs font-semibold shrink-0 ${
                      selected ? 'bg-[#0F5A42] text-white' : 'bg-white border border-[#D4DAD6] text-[#55635D]'
                    }`}
                  >
                    {OPTION_LETTERS[idx] || idx + 1}
                  </span>
                  <span className="text-[15px] leading-relaxed">{opt}</span>
                </button>
              );
            })}
          </div>

          {/* Navigation Row */}
          <div className="pt-5 border-t border-[#ECEFEA] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                disabled={currentIdx === 0}
                className="px-4 py-2 border border-[#E2E5E1] text-sm text-[#14201C] rounded-lg hover:bg-[#F6F7F5] disabled:opacity-40 flex items-center gap-1.5 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
                <span>السابق</span>
              </button>
              {currentIdx < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="px-4 py-2 bg-[#14201C] text-white text-sm font-medium rounded-lg hover:bg-[#0F5A42] flex items-center gap-1.5 cursor-pointer"
                >
                  <span>التالي</span>
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div className="flex items-center gap-3">
              <span className="text-xs text-[#55635D] font-mono tabular-nums">
                تم حل {answeredCount} من {questions.length}
              </span>
              <button
                type="button"
                onClick={() => void handleSubmitExam()}
                className="px-5 py-2.5 bg-[#0F5A42] text-white text-sm font-medium rounded-lg hover:bg-[#0B4533] transition-colors cursor-pointer"
              >
                تصحيح الامتحان
              </button>
            </div>
          </div>
        </div>

        {/* Question Jump Strip */}
        <div className="flex flex-wrap gap-2 justify-center">
          {questions.map((q, idx) => {
            const isAns = typeof answers[q.id] === 'number';
            const isCur = idx === currentIdx;
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => setCurrentIdx(idx)}
                className={`w-9 h-9 rounded-lg text-xs font-mono tabular-nums transition-colors cursor-pointer ${
                  isCur
                    ? 'bg-[#0F5A42] text-white font-semibold'
                    : isAns
                    ? 'bg-[#DCE8E2] text-[#0F5A42]'
                    : 'bg-white border border-[#E2E5E1] text-[#55635D]'
                }`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (phase === 'results' && resultRecord) {
    const passed = resultRecord.scorePercent >= 60;
    return (
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Score Summary */}
        <div className="bg-white border border-[#E2E5E1] rounded-xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="text-xs text-[#55635D]">
              نتيجة الامتحان <span aria-hidden="true">·</span> {resultRecord.grade} <span aria-hidden="true">·</span> {resultRecord.subject}
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#14201C]">
              {resultRecord.title}
            </h2>
            <p className="text-sm text-[#55635D]">
              {passed
                ? 'أداء ممتاز! راجع الشرح لأي سؤال أخطأت فيه لتثبيت الفكرة.'
                : 'بداية جيدة جداً. راجع الأسئلة بالأسفل واضغط على شرحها على السبورة ثم أعد المحاولة.'}
            </p>
          </div>

          <div className="flex items-center gap-6 shrink-0 border-t md:border-t-0 pt-4 md:pt-0 border-[#ECEFEA]">
            <div>
              <div className="text-xs text-[#55635D]">الدرجة</div>
              <div
                className={`font-mono text-4xl font-semibold tabular-nums mt-0.5 ${
                  passed ? 'text-[#0F5A42]' : 'text-[#A6510D]'
                }`}
              >
                {resultRecord.scorePercent}%
              </div>
            </div>
            <div>
              <div className="text-xs text-[#55635D]">الصحيحة</div>
              <div className="font-mono text-2xl font-semibold text-[#14201C] tabular-nums mt-0.5">
                {resultRecord.correctCount} / {resultRecord.totalQuestions}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#55635D]">الوقت</div>
              <div className="font-mono text-2xl font-semibold text-[#14201C] tabular-nums mt-0.5">
                {formatTimer(resultRecord.durationSeconds)}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => {
              setAnswers({});
              setCurrentIdx(0);
              setElapsedSeconds(0);
              setPhase('running');
            }}
            className="px-4 py-2.5 bg-[#0F5A42] text-white text-sm font-medium rounded-lg hover:bg-[#0B4533] flex items-center gap-2 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>إعادة نفس الامتحان</span>
          </button>
          <button
            type="button"
            onClick={() => setPhase('setup')}
            className="px-4 py-2.5 border border-[#E2E5E1] bg-white text-[#14201C] text-sm font-medium rounded-lg hover:bg-[#F6F7F5] cursor-pointer"
          >
            إنشاء امتحان جديد
          </button>
        </div>

        {/* Question-by-Question Review */}
        <div className="bg-white border border-[#E2E5E1] rounded-xl divide-y divide-[#ECEFEA]">
          {resultRecord.questions.map((q, idx) => {
            const isCorrect = q.selectedIndex === q.correctIndex;
            const userAnswer =
              typeof q.selectedIndex === 'number' && q.selectedIndex >= 0
                ? q.options[q.selectedIndex]
                : 'لم تتم الإجابة';
            return (
              <div key={q.id} className="p-6 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                        isCorrect
                          ? 'bg-[#E2F0EA] text-[#0F5A42]'
                          : 'bg-[#FBECE9] text-[#9A3324]'
                      }`}
                    >
                      {isCorrect ? (
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </span>
                    <div>
                      <div className="text-xs text-[#6B7973] mb-1">
                        سؤال {idx + 1} <span aria-hidden="true">·</span> {isCorrect ? 'إجابة صحيحة' : 'تحتاج مراجعة'}
                      </div>
                      <h3 className="font-display text-base font-bold text-[#14201C]">
                        {q.prompt}
                      </h3>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={explainingId === q.id}
                    onClick={() => void handleExplainClick(q)}
                    className="px-3.5 py-2 text-xs font-medium text-[#0F5A42] border border-[#BFD4CB] rounded-lg hover:bg-[#EEF4F1] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {explainingId === q.id ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        <span>جاري فتح السبورة</span>
                      </>
                    ) : (
                      <>
                        <Presentation className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>اشرح على السبورة</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="ps-9 space-y-1.5 text-sm">
                  <p className="text-[#55635D]">
                    إجابتك: <span className="font-medium text-[#14201C]">{userAnswer}</span>
                  </p>
                  {!isCorrect && (
                    <p className="text-[#0F5A42]">
                      الإجابة الصحيحة: <span className="font-semibold">{q.options[q.correctIndex]}</span>
                    </p>
                  )}
                  <p className="text-[#32403B] leading-relaxed pt-1">{q.explanation}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      <div className="lg:col-span-7 bg-white border border-[#E2E5E1] rounded-xl p-6 sm:p-8 flex flex-col gap-6">
        <div className="space-y-2">
          <div className="text-xs text-[#55635D]">الامتحانات والتقييم الذاتي</div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#14201C] text-balance">
            اختبر فهمك بعد المذاكرة واحصل على تصحيح وشرح فوري
          </h1>
          <p className="text-sm text-[#55635D] leading-relaxed">
            يمكنك إنشاء امتحان من منهج سنتك الدراسية أو مباشرة من كتاب قمت برفعه وتلخيصه، وأي سؤال تخطئ فيه يمكنك نقله فوراً إلى سبورة الشرح بالصوت.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void startExam();
          }}
          className="space-y-5"
        >
          {/* Source Toggle */}
          <div className="inline-flex p-1 bg-[#F0F2EF] rounded-lg">
            <button
              type="button"
              onClick={() => setSourceMode('topic')}
              className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sourceMode === 'topic'
                  ? 'bg-white text-[#14201C] shadow-xs'
                  : 'text-[#55635D] hover:text-[#14201C]'
              }`}
            >
              من موضوع / منهج المادة
            </button>
            <button
              type="button"
              onClick={() => setSourceMode('book')}
              className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sourceMode === 'book'
                  ? 'bg-white text-[#14201C] shadow-xs'
                  : 'text-[#55635D] hover:text-[#14201C]'
              }`}
            >
              من كتاب مرفوع ({books.length})
            </button>
          </div>

          {sourceMode === 'topic' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5 block">
                  <span className="text-xs font-medium text-[#14201C]">السنة الدراسية</span>
                  <select
                    value={grade}
                    onChange={(e) => {
                      const nextG = e.target.value;
                      onGradeChange(nextG);
                      const nextSubs = getSubjectsForGrade(nextG);
                      if (!nextSubs.includes(subject)) onSubjectChange(nextSubs[0]);
                    }}
                    className="w-full bg-[#F6F7F5] border border-[#E2E5E1] rounded-lg px-3.5 py-2.5 text-sm text-[#14201C] focus:outline-none focus:border-[#0F5A42] cursor-pointer"
                  >
                    {GRADE_OPTIONS.map((g) => (
                      <option key={g.id} value={g.label}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5 block">
                  <span className="text-xs font-medium text-[#14201C]">المادة</span>
                  <select
                    value={subject}
                    onChange={(e) => onSubjectChange(e.target.value)}
                    className="w-full bg-[#F6F7F5] border border-[#E2E5E1] rounded-lg px-3.5 py-2.5 text-sm text-[#14201C] focus:outline-none focus:border-[#0F5A42] cursor-pointer"
                  >
                    {subjects.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="space-y-1.5 block">
                <span className="text-xs font-medium text-[#14201C]">
                  اسم الدرس أو الوحدة <span className="text-[#74827B] font-normal">(اختياري)</span>
                </span>
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder={`مثال: قانون أوم، أو اتركه فارغاً لامتحان شامل في ${subject}`}
                  className="w-full bg-[#F6F7F5] border border-[#E2E5E1] rounded-lg px-3.5 py-2.5 text-sm text-[#14201C] placeholder:text-[#74827B] focus:outline-none focus:border-[#0F5A42]"
                />
              </label>
            </div>
          ) : (
            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-[#14201C]">اختر الكتاب أو الملخص</span>
              {books.length === 0 ? (
                <div className="bg-[#F6F7F5] border border-[#E2E5E1] rounded-lg p-4 text-sm text-[#55635D]">
                  لا توجد كتب مرفوعة حالياً. ارفع كتابك من قسم «ارفع الكتاب» أو اختر الامتحان من موضوع المادة.
                </div>
              ) : (
                <select
                  value={selectedBookId || books[0].id}
                  onChange={(e) => setSelectedBookId(e.target.value)}
                  className="w-full bg-[#F6F7F5] border border-[#E2E5E1] rounded-lg px-3.5 py-2.5 text-sm text-[#14201C] focus:outline-none focus:border-[#0F5A42] cursor-pointer"
                >
                  {books.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} — {b.subject} ({b.grade})
                    </option>
                  ))}
                </select>
              )}
            </label>
          )}

          {/* Difficulty Levels Selector */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-[#14201C] block">اختر مستوى الامتحان</span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {DIFF_OPTIONS.map((opt) => {
                const active = difficulty === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDifficulty(opt.id)}
                    className={`text-right px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#EEF4F1] border-[#0F5A42] text-[#0B3B2B]'
                        : 'bg-[#F8FAF8] border-[#E2E5E1] text-[#14201C] hover:border-[#A7BAB2]'
                    }`}
                  >
                    <div className="text-sm font-semibold leading-snug">{opt.label}</div>
                    <div className="text-[11px] text-[#5F6E67] mt-0.5 leading-snug">
                      {opt.hint}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Question Count */}
          <label className="space-y-1.5 block max-w-[240px]">
            <span className="text-xs font-medium text-[#14201C]">عدد الأسئلة</span>
            <select
              value={questionCount}
              onChange={(e) => setQuestionCount(Number(e.target.value))}
              className="w-full bg-[#F6F7F5] border border-[#E2E5E1] rounded-lg px-3.5 py-2.5 text-sm font-mono text-[#14201C] focus:outline-none focus:border-[#0F5A42] cursor-pointer"
            >
              <option value={5}>5 أسئلة</option>
              <option value={6}>6 أسئلة</option>
              <option value={8}>8 أسئلة</option>
              <option value={10}>10 أسئلة</option>
            </select>
          </label>

          {error && (
            <div
              role="alert"
              className="bg-[#FDF3F2] border border-[#E8C1BC] text-[#8E2B1E] rounded-lg px-4 py-3 text-sm"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={generating}
            className="w-full sm:w-auto px-6 py-3 bg-[#0F5A42] text-white text-sm font-medium rounded-lg hover:bg-[#0B4533] disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            {generating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>جاري إعداد أسئلة الامتحان...</span>
              </>
            ) : (
              <span>ابدأ الامتحان الآن</span>
            )}
          </button>
        </form>
      </div>

      {/* Right Visual Panel */}
      <div className="lg:col-span-5 relative rounded-xl overflow-hidden border border-[#E2E5E1] min-h-[280px] bg-[#ECECE7]">
        <img
          src="/src/assets/images/exam_focus_visual_1797792029982.jpg"
          alt="مكتب مذاكرة هادئ مع مؤقت ودفتر امتحان"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#14201C]/85 via-[#14201C]/20 to-transparent flex flex-col justify-end p-6 text-white">
          <h2 className="font-display text-xl font-bold leading-snug mb-2">
            امتحان يحاكي أجواء الاختبار الحقيقي
          </h2>
          <p className="text-sm text-[#E5EBE8] leading-relaxed">
            أسئلة اختيار من متعدد وصح أو خطأ مع مؤقت زمني، وتصحيح فوري يوضح سبب الإجابة الصحيحة لكل سؤال.
          </p>
        </div>
      </div>
    </section>
  );
}

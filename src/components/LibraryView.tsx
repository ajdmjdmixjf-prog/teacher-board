import { useState } from 'react';
import { Trash2, Presentation, ClipboardCheck, BookOpen } from 'lucide-react';
import type {
  BookSummaryRecord,
  ChalkboardLessonRecord,
  ExamAttemptRecord,
  ExamDifficulty,
} from '../types';

const DIFF_LABELS: Record<ExamDifficulty, string> = {
  foundation: 'تأسيسي',
  easy: 'سهل',
  medium: 'متوسط',
  hard: 'متقدم',
  expert: 'فائق',
  olympiad: 'تحدي الأوائل',
};

interface LibraryViewProps {
  isSignedIn: boolean;
  onSignIn: () => void;
  books: BookSummaryRecord[];
  lessons: ChalkboardLessonRecord[];
  examAttempts: ExamAttemptRecord[];
  onOpenBookOnBoard: (book: BookSummaryRecord) => void;
  onStartExamFromBook: (book: BookSummaryRecord) => void;
  onDeleteBook: (id: string) => void;
  onOpenLesson: (lesson: ChalkboardLessonRecord) => void;
  onDeleteLesson: (id: string) => void;
  onDeleteAttempt: (id: string) => void;
}

function formatDateAr(ms: number): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(ms));
  } catch {
    return '';
  }
}

export function LibraryView({
  isSignedIn,
  onSignIn,
  books,
  lessons,
  examAttempts,
  onOpenBookOnBoard,
  onStartExamFromBook,
  onDeleteBook,
  onOpenLesson,
  onDeleteLesson,
  onDeleteAttempt,
}: LibraryViewProps) {
  const [tab, setTab] = useState<'books' | 'lessons' | 'exams'>('books');

  const avgScore =
    examAttempts.length > 0
      ? Math.round(
          examAttempts.reduce((acc, a) => acc + a.scorePercent, 0) / examAttempts.length
        )
      : null;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E2E5E1] rounded-xl p-6 sm:p-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div className="space-y-2">
          <div className="text-xs text-[#55635D]">مكتبتي الدراسية</div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#14201C]">
            كل كتبك الملخصة ودروسك ونتائج امتحاناتك في مكان واحد
          </h1>
          {!isSignedIn && (
            <p className="text-sm text-[#55635D]">
              سجّل الدخول بحساب Google ليتم حفظ كتبك ونتائج امتحاناتك والعودة إليها من أي جهاز.{' '}
              <button
                type="button"
                onClick={onSignIn}
                className="text-[#0F5A42] font-medium underline underline-offset-4 cursor-pointer"
              >
                تسجيل الدخول الآن
              </button>
            </p>
          )}
        </div>

        {/* Clean Summary Figures */}
        <div className="flex items-center gap-8 shrink-0">
          <div>
            <div className="text-xs text-[#55635D]">الكتب</div>
            <div className="font-mono text-2xl font-semibold text-[#14201C] tabular-nums">
              {books.length}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#55635D]">الدروس</div>
            <div className="font-mono text-2xl font-semibold text-[#14201C] tabular-nums">
              {lessons.length}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#55635D]">متوسط الامتحانات</div>
            <div className="font-mono text-2xl font-semibold text-[#0F5A42] tabular-nums">
              {avgScore === null ? '—' : `${avgScore}%`}
            </div>
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="inline-flex p-1 bg-[#E8ECE7] rounded-lg">
        <button
          type="button"
          onClick={() => setTab('books')}
          className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            tab === 'books' ? 'bg-white text-[#14201C] shadow-xs' : 'text-[#55635D] hover:text-[#14201C]'
          }`}
        >
          الكتب والملخصات ({books.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('lessons')}
          className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            tab === 'lessons' ? 'bg-white text-[#14201C] shadow-xs' : 'text-[#55635D] hover:text-[#14201C]'
          }`}
        >
          دروس السبورة ({lessons.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('exams')}
          className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            tab === 'exams' ? 'bg-white text-[#14201C] shadow-xs' : 'text-[#55635D] hover:text-[#14201C]'
          }`}
        >
          نتائج الامتحانات ({examAttempts.length})
        </button>
      </div>

      {/* Content Lists */}
      <div className="bg-white border border-[#E2E5E1] rounded-xl divide-y divide-[#ECEFEA]">
        {tab === 'books' &&
          (books.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <BookOpen className="w-7 h-7 text-[#8C9A94] mx-auto" aria-hidden="true" />
              <p className="text-sm font-medium text-[#14201C]">لم تقم برفع أي كتب بعد</p>
              <p className="text-xs text-[#6B7973]">
                انتقل إلى قسم «ارفع الكتاب» لتحميل أول ملف وتلخيصه.
              </p>
            </div>
          ) : (
            books.map((book) => (
              <div
                key={book.id}
                className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="text-xs text-[#55635D]">
                    {book.subject} <span aria-hidden="true">·</span> {book.grade}{' '}
                    <span aria-hidden="true">·</span> {formatDateAr(book.createdAtMs)}
                  </div>
                  <h3 className="font-display text-lg font-bold text-[#14201C] truncate">
                    {book.title}
                  </h3>
                  <p className="text-sm text-[#55635D] line-clamp-2 max-w-2xl">{book.summary}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenBookOnBoard(book)}
                    className="px-3.5 py-2 bg-[#0F5A42] text-white text-xs font-medium rounded-lg hover:bg-[#0B4533] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Presentation className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>اشرح على السبورة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartExamFromBook(book)}
                    className="px-3.5 py-2 border border-[#E2E5E1] text-[#14201C] text-xs font-medium rounded-lg hover:bg-[#F6F7F5] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>امتحان</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteBook(book.id)}
                    aria-label="حذف الملخص"
                    className="p-2 text-[#6B7973] hover:text-[#9A3324] rounded-lg hover:bg-[#FDF3F2] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))
          ))}

        {tab === 'lessons' &&
          (lessons.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Presentation className="w-7 h-7 text-[#8C9A94] mx-auto" aria-hidden="true" />
              <p className="text-sm font-medium text-[#14201C]">لا توجد دروس محفوظة حتى الآن</p>
              <p className="text-xs text-[#6B7973]">
                اضغط «حفظ في مكتبتي» داخل سبورة الشرح للاحتفاظ بأي درس.
              </p>
            </div>
          ) : (
            lessons.map((lesson) => (
              <div
                key={lesson.id}
                className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="text-xs text-[#55635D]">
                    {lesson.subject} <span aria-hidden="true">·</span> {lesson.grade}{' '}
                    <span aria-hidden="true">·</span> {lesson.steps.length} خطوات{' '}
                    <span aria-hidden="true">·</span> {formatDateAr(lesson.createdAtMs)}
                  </div>
                  <h3 className="font-display text-lg font-bold text-[#14201C] truncate">
                    {lesson.title}
                  </h3>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenLesson(lesson)}
                    className="px-4 py-2 bg-[#0F5A42] text-white text-xs font-medium rounded-lg hover:bg-[#0B4533] whitespace-nowrap cursor-pointer"
                  >
                    فتح على السبورة
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteLesson(lesson.id)}
                    aria-label="حذف الدرس"
                    className="p-2 text-[#6B7973] hover:text-[#9A3324] rounded-lg hover:bg-[#FDF3F2] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))
          ))}

        {tab === 'exams' &&
          (examAttempts.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <ClipboardCheck className="w-7 h-7 text-[#8C9A94] mx-auto" aria-hidden="true" />
              <p className="text-sm font-medium text-[#14201C]">لم تُجرِ أي امتحانات بعد</p>
              <p className="text-xs text-[#6B7973]">
                اختبر نفسك في قسم «الامتحانات» لمتابعة تقدمك الدراسي.
              </p>
            </div>
          ) : (
            examAttempts.map((att) => (
              <div
                key={att.id}
                className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="text-xs text-[#55635D]">
                    {att.subject} <span aria-hidden="true">·</span> {att.grade}{' '}
                    <span aria-hidden="true">·</span> {DIFF_LABELS[att.difficulty] || att.difficulty}{' '}
                    <span aria-hidden="true">·</span> {formatDateAr(att.createdAtMs)}
                  </div>
                  <h3 className="font-display text-lg font-bold text-[#14201C] truncate">
                    {att.title}
                  </h3>
                </div>

                <div className="flex items-center gap-5 shrink-0">
                  <div className="text-left">
                    <div
                      className={`font-mono text-xl font-semibold tabular-nums ${
                        att.scorePercent >= 60 ? 'text-[#0F5A42]' : 'text-[#A6510D]'
                      }`}
                    >
                      {att.scorePercent}%
                    </div>
                    <div className="text-xs text-[#6B7973] font-mono tabular-nums">
                      {att.correctCount} / {att.totalQuestions}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteAttempt(att.id)}
                    aria-label="حذف نتيجة الامتحان"
                    className="p-2 text-[#6B7973] hover:text-[#9A3324] rounded-lg hover:bg-[#FDF3F2] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))
          ))}
      </div>
    </div>
  );
}

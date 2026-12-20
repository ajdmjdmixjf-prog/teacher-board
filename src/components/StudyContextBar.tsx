import { GraduationCap, BookOpen } from 'lucide-react';
import { GRADE_OPTIONS, getSubjectsForGrade } from '../data/curriculum';

interface StudyContextBarProps {
  grade: string;
  subject: string;
  onGradeChange: (grade: string) => void;
  onSubjectChange: (subject: string) => void;
  compact?: boolean;
}

export function StudyContextBar({
  grade,
  subject,
  onGradeChange,
  onSubjectChange,
  compact = false,
}: StudyContextBarProps) {
  const subjects = getSubjectsForGrade(grade);

  return (
    <div
      className={`bg-white border border-[#E2E5E1] rounded-xl ${
        compact ? 'px-4 py-3' : 'px-5 py-4'
      } flex flex-col md:flex-row md:items-center gap-4`}
    >
      <div className="flex items-center gap-2 text-xs text-[#55635D] shrink-0">
        <span>إعدادات الطالب</span>
        <span aria-hidden="true">·</span>
        <span className="text-[#14201C] font-medium">يتعرّف المعلم تلقائياً على سنتك ومادتك</span>
      </div>

      <div className="flex-1 flex flex-col sm:flex-row gap-3 md:justify-end">
        <label className="flex items-center gap-2.5 bg-[#F6F7F5] border border-[#E2E5E1] rounded-lg px-3 py-2 min-w-0 sm:min-w-[210px] focus-within:border-[#0F5A42] transition-colors">
          <GraduationCap className="w-4 h-4 text-[#0F5A42] shrink-0" aria-hidden="true" />
          <span className="text-xs text-[#55635D] whitespace-nowrap shrink-0">السنة</span>
          <select
            value={grade}
            onChange={(e) => {
              const nextGrade = e.target.value;
              onGradeChange(nextGrade);
              const nextSubjects = getSubjectsForGrade(nextGrade);
              if (!nextSubjects.includes(subject)) {
                onSubjectChange(nextSubjects[0]);
              }
            }}
            aria-label="اختيار السنة الدراسية"
            className="w-full bg-transparent text-sm font-medium text-[#14201C] focus:outline-none cursor-pointer truncate"
          >
            {GRADE_OPTIONS.map((g) => (
              <option key={g.id} value={g.label}>
                {g.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-2.5 bg-[#F6F7F5] border border-[#E2E5E1] rounded-lg px-3 py-2 min-w-0 sm:min-w-[200px] focus-within:border-[#0F5A42] transition-colors">
          <BookOpen className="w-4 h-4 text-[#0F5A42] shrink-0" aria-hidden="true" />
          <span className="text-xs text-[#55635D] whitespace-nowrap shrink-0">المادة</span>
          <select
            value={subject}
            onChange={(e) => onSubjectChange(e.target.value)}
            aria-label="اختيار المادة الدراسية"
            className="w-full bg-transparent text-sm font-medium text-[#14201C] focus:outline-none cursor-pointer truncate"
          >
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

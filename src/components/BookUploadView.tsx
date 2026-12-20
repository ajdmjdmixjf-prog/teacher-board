import React, { useRef, useState } from 'react';
import {
  UploadCloud,
  FileText,
  Image as ImageIcon,
  AlignRight,
  Loader2,
  Presentation,
  ClipboardCheck,
  Check,
  Trash2,
  Plus,
  Info,
} from 'lucide-react';
import type { BookSummaryRecord, ChalkboardLessonRecord } from '../types';
import { GRADE_OPTIONS, getSubjectsForGrade } from '../data/curriculum';

interface QueuedSource {
  id: string;
  kind: 'file' | 'text';
  label: string;
  file?: File;
  textContent?: string;
  sizeBytes: number;
  mimeType: string;
}

interface BookUploadViewProps {
  grade: string;
  subject: string;
  onGradeChange: (grade: string) => void;
  onSubjectChange: (subject: string) => void;
  onBookCreated: (book: BookSummaryRecord) => Promise<void>;
  onOpenLessonFromBook: (lesson: ChalkboardLessonRecord) => void;
  onStartExamFromBook: (book: BookSummaryRecord) => void;
  latestBook: BookSummaryRecord | null;
}

const MAX_SOURCES = 12;
const MAX_SINGLE_BINARY_BYTES = 18 * 1024 * 1024; // 18 MB per PDF/Image part
const TEXT_CHUNK_CHARS = 22000;
const MAX_TEXT_CHUNKS_PER_FILE = 8;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function BookUploadView({
  grade,
  subject,
  onGradeChange,
  onSubjectChange,
  onBookCreated,
  onOpenLessonFromBook,
  onStartExamFromBook,
  latestBook,
}: BookUploadViewProps) {
  const [title, setTitle] = useState('');
  const [sources, setSources] = useState<QueuedSource[]>([]);
  const [showTextAdder, setShowTextAdder] = useState(false);
  const [noteLabel, setNoteLabel] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BookSummaryRecord | null>(latestBook);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const subjects = getSubjectsForGrade(grade);
  const totalBytes = sources.reduce((acc, s) => acc + s.sizeBytes, 0);

  const addFiles = (fileList: FileList | File[]) => {
    setError(null);
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const okTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain'];
    const added: QueuedSource[] = [];
    const rejected: string[] = [];

    for (const file of incoming) {
      if (sources.length + added.length >= MAX_SOURCES) {
        rejected.push(`الحد الأقصى هو ${MAX_SOURCES} مصدراً في الدفعة الواحدة.`);
        break;
      }

      const lower = file.name.toLowerCase();
      const isTextFile = file.type === 'text/plain' || lower.endsWith('.txt') || lower.endsWith('.md');

      if (!okTypes.includes(file.type) && !isTextFile) {
        rejected.push(`«${file.name}»: صيغة غير مدعومة (استخدم PDF أو صورة أو TXT).`);
        continue;
      }

      if (!isTextFile && file.size > MAX_SINGLE_BINARY_BYTES) {
        rejected.push(
          `«${file.name}» (${formatBytes(file.size)}): يتجاوز حد الجزء الواحد للرفع المباشر (18 MB). قسّمه إلى فصول أصغر أو ارفع صفحاته كمجموعة ملفات.`
        );
        continue;
      }

      added.push({
        id: `src_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        kind: 'file',
        label: file.name,
        file,
        sizeBytes: file.size,
        mimeType: isTextFile ? 'text/plain' : file.type || 'application/pdf',
      });
    }

    if (added.length > 0) {
      setSources((prev) => [...prev, ...added]);
      if (!title.trim()) {
        setTitle(added[0].label.replace(/\.[^.]+$/, ''));
      }
    }
    if (rejected.length > 0) {
      setError(rejected.join(' '));
    }
  };

  const handleAddTextSource = () => {
    const trimmed = pastedText.trim();
    if (trimmed.length < 25) {
      setError('اكتب أو الصق 25 حرفاً على الأقل لإضافة مصدر نصي.');
      return;
    }
    if (sources.length >= MAX_SOURCES) {
      setError(`الحد الأقصى هو ${MAX_SOURCES} مصدراً في الدفعة الواحدة.`);
      return;
    }
    const label = noteLabel.trim() || `ملاحظات مضافة ${sources.filter((s) => s.kind === 'text').length + 1}`;
    setSources((prev) => [
      ...prev,
      {
        id: `txt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        kind: 'text',
        label,
        textContent: trimmed,
        sizeBytes: new Blob([trimmed]).size,
        mimeType: 'text/plain',
      },
    ]);
    if (!title.trim()) setTitle(label);
    setNoteLabel('');
    setPastedText('');
    setShowTextAdder(false);
    setError(null);
  };

  const removeSource = (id: string) => {
    setSources((prev) => prev.filter((s) => s.id !== id));
  };

  const readFileAsBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        const comma = res.indexOf(',');
        resolve(comma >= 0 ? res.slice(comma + 1) : res);
      };
      reader.onerror = () => reject(new Error(`تعذر قراءة الملف «${file.name}».`));
      reader.readAsDataURL(file);
    });

  // Slice even very large TXT/MD files lazily without loading everything into RAM
  const readTextFileChunks = async (file: File): Promise<string[]> => {
    const chunks: string[] = [];
    const total = file.size;
    const stepBytes = Math.max(TEXT_CHUNK_CHARS, Math.ceil(total / MAX_TEXT_CHUNKS_PER_FILE));
    let offset = 0;
    while (offset < total && chunks.length < MAX_TEXT_CHUNKS_PER_FILE) {
      const slice = file.slice(offset, Math.min(total, offset + stepBytes));
      const text = (await slice.text()).trim();
      if (text.length > 0) chunks.push(text.slice(0, 28000));
      offset += stepBytes;
    }
    return chunks;
  };

  const handleSummarize = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (sources.length === 0) {
      setError('أضف كتاباً أو ملفاً أو نصاً واحداً على الأقل قبل التلخيص.');
      return;
    }

    setLoading(true);
    setProgressPct(5);
    setProgressText('جاري تجهيز المصادر...');

    try {
      // Single source fast path for PDF/image or short text
      if (sources.length === 1) {
        const single = sources[0];
        const isBigText = single.kind === 'file' && single.mimeType === 'text/plain' && single.sizeBytes > TEXT_CHUNK_CHARS;
        if (!isBigText) {
          setProgressPct(35);
          setProgressText(`جاري قراءة وتلخيص «${single.label}»...`);
          let payload: Record<string, unknown> = {
            grade,
            subject,
            title: title.trim(),
            fileName: single.label,
          };
          if (single.kind === 'text') {
            payload.textContent = single.textContent || '';
          } else if (single.file && single.mimeType === 'text/plain') {
            payload.textContent = (await single.file.text()).slice(0, 29000);
          } else if (single.file) {
            payload.mimeType = single.mimeType;
            payload.fileBase64 = await readFileAsBase64(single.file);
          }

          const res = await fetch('/api/books/summarize', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data?.error || 'حدث خطأ أثناء التلخيص.');

          const created: BookSummaryRecord = {
            id: `book_${Date.now()}`,
            title: data.title || title.trim() || `ملخص ${subject}`,
            grade: data.grade || grade,
            subject: data.subject || subject,
            sourceType: data.sourceType === 'pdf' || data.sourceType === 'image' ? data.sourceType : 'text',
            fileName: single.label.slice(0, 160),
            summary: data.summary || '',
            keyPoints: Array.isArray(data.keyPoints) ? data.keyPoints : [],
            definitions: Array.isArray(data.definitions) ? data.definitions : [],
            lessonSteps: Array.isArray(data.lessonSteps) ? data.lessonSteps : [],
            createdAtMs: Date.now(),
          };
          setProgressPct(100);
          setResult(created);
          await onBookCreated(created);
          setSources([]);
          return;
        }
      }

      // Multi-source / Large text chunked pipeline
      interface ChunkJob {
        label: string;
        mimeType?: string;
        file?: File;
        textContent?: string;
      }

      const jobs: ChunkJob[] = [];
      for (const s of sources) {
        if (s.kind === 'text') {
          const text = s.textContent || '';
          if (text.length <= TEXT_CHUNK_CHARS) {
            jobs.push({ label: s.label, textContent: text });
          } else {
            const parts = Math.min(MAX_TEXT_CHUNKS_PER_FILE, Math.ceil(text.length / TEXT_CHUNK_CHARS));
            for (let i = 0; i < parts; i++) {
              jobs.push({
                label: `${s.label} — جزء ${i + 1}`,
                textContent: text.slice(i * TEXT_CHUNK_CHARS, (i + 1) * TEXT_CHUNK_CHARS),
              });
            }
          }
        } else if (s.file && s.mimeType === 'text/plain') {
          const parts = await readTextFileChunks(s.file);
          parts.forEach((partText, idx) => {
            jobs.push({
              label: parts.length > 1 ? `${s.label} — جزء ${idx + 1}` : s.label,
              textContent: partText,
            });
          });
        } else if (s.file) {
          jobs.push({ label: s.label, mimeType: s.mimeType, file: s.file });
        }
      }

      const chunkSummaries: Array<{
        sourceLabel: string;
        summary: string;
        keyPoints: string[];
        definitions: Array<{ term: string; definition: string }>;
      }> = [];

      for (let i = 0; i < jobs.length; i++) {
        const job = jobs[i];
        setProgressText(`جاري تلخيص المصدر ${i + 1} من ${jobs.length}: «${job.label}»...`);
        setProgressPct(Math.round(10 + ((i + 0.5) / jobs.length) * 65));

        const body: Record<string, unknown> = {
          grade,
          subject,
          sourceLabel: job.label,
        };
        if (job.textContent) {
          body.textContent = job.textContent;
        } else if (job.file && job.mimeType) {
          body.mimeType = job.mimeType;
          body.fileBase64 = await readFileAsBase64(job.file);
        }

        const res = await fetch('/api/books/summarize-chunk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `تعذر تلخيص «${job.label}».`);
        }
        chunkSummaries.push({
          sourceLabel: job.label,
          summary: data.summary || '',
          keyPoints: Array.isArray(data.keyPoints) ? data.keyPoints : [],
          definitions: Array.isArray(data.definitions) ? data.definitions : [],
        });
      }

      setProgressText(`جاري دمج ${chunkSummaries.length} مصادر في ملخص واحد ودرس على السبورة...`);
      setProgressPct(85);

      const mergeRes = await fetch('/api/books/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grade,
          subject,
          title: title.trim(),
          chunks: chunkSummaries,
        }),
      });
      const merged = await mergeRes.json();
      if (!mergeRes.ok) {
        throw new Error(merged?.error || 'تعذر دمج المصادر حالياً.');
      }

      const firstType = sources[0]?.mimeType || '';
      const sourceType: 'pdf' | 'image' | 'text' =
        firstType === 'application/pdf' ? 'pdf' : firstType.startsWith('image/') ? 'image' : 'text';
      const combinedName =
        sources.length > 1
          ? `${sources[0].label} + ${sources.length - 1} مصادر أخرى`
          : sources[0].label;

      const created: BookSummaryRecord = {
        id: `book_${Date.now()}`,
        title: merged.title || title.trim() || `ملخص ${subject}`,
        grade: merged.grade || grade,
        subject: merged.subject || subject,
        sourceType,
        fileName: combinedName.slice(0, 160),
        summary: merged.summary || '',
        keyPoints: Array.isArray(merged.keyPoints) ? merged.keyPoints : [],
        definitions: Array.isArray(merged.definitions) ? merged.definitions : [],
        lessonSteps: Array.isArray(merged.lessonSteps) ? merged.lessonSteps : [],
        createdAtMs: Date.now(),
      };

      setProgressPct(100);
      setResult(created);
      await onBookCreated(created);
      setSources([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تلخيص المصادر حالياً.');
    } finally {
      setLoading(false);
      setProgressText(null);
      setProgressPct(0);
    }
  };

  const launchChalkboard = (book: BookSummaryRecord) => {
    const lesson: ChalkboardLessonRecord = {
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
    };
    onOpenLessonFromBook(lesson);
  };

  return (
    <div className="space-y-8">
      {/* Split Upload Section */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white border border-[#E2E5E1] rounded-xl p-6 sm:p-8 flex flex-col gap-6">
          <div className="space-y-2">
            <div className="text-xs text-[#55635D]">رفع الكتب والمصادر المتعددة</div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#14201C] text-balance">
              أضف كتابك أو أكثر من مصدر ليدمجها المعلم في ملخص واحد
            </h1>
            <p className="text-sm text-[#55635D] leading-relaxed max-w-2xl">
              يمكنك إضافة حتى {MAX_SOURCES} مصدراً معاً (ملفات PDF، صور صفحات الكتاب، ملفات نصية، أو ملاحظات ملصقة) وسيقوم المعلم بتلخيص كل مصدر ثم دمجها جميعاً على سبورة الشرح.
            </p>
          </div>

          <form onSubmit={handleSummarize} className="space-y-5">
            {/* Explicit Year & Subject Selectors */}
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
                <span className="text-xs font-medium text-[#14201C]">المادة التي سترفعها</span>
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
                عنوان حزمة المذاكرة أو الكتاب{' '}
                <span className="text-[#74827B] font-normal">(اختياري)</span>
              </span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: مراجعة الفصل الأول + ملخص الحصة"
                className="w-full bg-[#F6F7F5] border border-[#E2E5E1] rounded-lg px-3.5 py-2.5 text-sm text-[#14201C] placeholder:text-[#74827B] focus:outline-none focus:border-[#0F5A42]"
              />
            </label>

            {/* Dropzone for MULTIPLE files */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border border-dashed rounded-xl p-7 text-center cursor-pointer transition-colors ${
                dragActive
                  ? 'border-[#0F5A42] bg-[#EEF4F1]'
                  : 'border-[#C6CEC9] bg-[#F8FAF8] hover:border-[#0F5A42]'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.txt,.md,image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  if (e.target.files?.length) addFiles(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <UploadCloud className="w-8 h-8 text-[#0F5A42] mx-auto mb-2" aria-hidden="true" />
              <p className="text-sm font-medium text-[#14201C]">
                اسحب ملفاتك هنا أو اضغط لإضافة أكثر من كتاب أو صفحة معاً
              </p>
              <p className="text-xs text-[#6B7973] mt-1">
                PDF أو صور (JPG / PNG / WebP) حتى 18 MB لكل ملف، أو ملفات نصية TXT / MD تُقسَّم تلقائياً إلى أجزاء
              </p>
            </div>

            {/* Add extra pasted text source */}
            {!showTextAdder ? (
              <button
                type="button"
                onClick={() => setShowTextAdder(true)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F5A42] hover:underline underline-offset-4 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>أضف مصدراً نصياً أو ملاحظات إضافية</span>
              </button>
            ) : (
              <div className="bg-[#F8FAF8] border border-[#E2E5E1] rounded-xl p-4 space-y-3">
                <input
                  type="text"
                  value={noteLabel}
                  onChange={(e) => setNoteLabel(e.target.value)}
                  placeholder="اسم المصدر (مثال: ملاحظات المدرس أو ملخص درس)"
                  className="w-full bg-white border border-[#E2E5E1] rounded-lg px-3 py-2 text-sm text-[#14201C] focus:outline-none focus:border-[#0F5A42]"
                />
                <textarea
                  rows={4}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder="الصق هنا نص الفصل أو الملاحظات الإضافية..."
                  className="w-full bg-white border border-[#E2E5E1] rounded-lg p-3 text-sm text-[#14201C] leading-relaxed focus:outline-none focus:border-[#0F5A42]"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAddTextSource}
                    className="px-4 py-1.5 bg-[#0F5A42] text-white text-xs font-medium rounded-lg hover:bg-[#0B4533] cursor-pointer"
                  >
                    إضافة إلى القائمة
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowTextAdder(false);
                      setPastedText('');
                      setNoteLabel('');
                    }}
                    className="px-3 py-1.5 text-xs text-[#55635D] hover:text-[#14201C] cursor-pointer"
                  >
                    إلغاء
                  </button>
                </div>
              </div>
            )}

            {/* Queued Sources List */}
            {sources.length > 0 && (
              <div className="border border-[#E2E5E1] rounded-xl divide-y divide-[#ECEFEA]">
                <div className="px-4 py-2.5 bg-[#F6F7F5] rounded-t-xl flex items-center justify-between text-xs text-[#55635D]">
                  <span>المصادر المضافة ({sources.length} / {MAX_SOURCES})</span>
                  <span className="font-mono tabular-nums">الحجم الكلي: {formatBytes(totalBytes)}</span>
                </div>
                {sources.map((src) => (
                  <div
                    key={src.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {src.kind === 'text' ? (
                        <AlignRight className="w-4 h-4 text-[#0F5A42] shrink-0" aria-hidden="true" />
                      ) : src.mimeType.startsWith('image/') ? (
                        <ImageIcon className="w-4 h-4 text-[#0F5A42] shrink-0" aria-hidden="true" />
                      ) : (
                        <FileText className="w-4 h-4 text-[#0F5A42] shrink-0" aria-hidden="true" />
                      )}
                      <span className="text-[#14201C] truncate">{src.label}</span>
                      <span className="text-xs text-[#6B7973] font-mono tabular-nums shrink-0">
                        {formatBytes(src.sizeBytes)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeSource(src.id)}
                      aria-label={`حذف ${src.label}`}
                      className="p-1.5 text-[#6B7973] hover:text-[#9A3324] rounded-md hover:bg-[#FDF3F2] transition-colors shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Honest Large-File Note */}
            <div className="flex items-start gap-2.5 text-xs text-[#55635D] bg-[#F6F7F5] border border-[#E2E5E1] rounded-lg p-3 leading-relaxed">
              <Info className="w-4 h-4 text-[#0F5A42] shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                ملاحظة تقنية: لا يدعم المتصفح أو الخادم رفع ملف واحد بحجم 12 جيجابايت دفعة واحدة؛ لذلك صممنا لك نظام «المصادر المتعددة» لتقسيم الكتب الكبيرة إلى فصول أو ملفات أصغر (حتى 18 MB لكل PDF أو صورة، مع تقسيم تلقائي للملفات النصية الكبيرة) ثم دمجها في ملخص واحد.
              </span>
            </div>

            {error && (
              <div
                role="alert"
                className="bg-[#FDF3F2] border border-[#E8C1BC] text-[#8E2B1E] rounded-lg px-4 py-3 text-sm"
              >
                {error}
              </div>
            )}

            {loading && progressText && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-[#0F5A42] font-medium">
                  <span>{progressText}</span>
                  <span className="font-mono tabular-nums">{progressPct}%</span>
                </div>
                <div className="w-full h-1.5 bg-[#E2E5E1] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#0F5A42] transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || sources.length === 0}
              className="w-full sm:w-auto px-6 py-3 bg-[#0F5A42] text-white text-sm font-medium rounded-lg hover:bg-[#0B4533] disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>جاري التلخيص والدمج...</span>
                </>
              ) : (
                <span>
                  {sources.length > 1
                    ? `لخّص وادمج ${sources.length} مصادر`
                    : 'لخّص الكتاب وجهّز سبورة الشرح'}
                </span>
              )}
            </button>
          </form>
        </div>

        {/* Right Editorial Image Panel */}
        <div className="lg:col-span-5 relative rounded-xl overflow-hidden border border-[#E2E5E1] min-h-[280px] bg-[#EAECE8]">
          <img
            src="/src/assets/images/book_desk_visual_1797792030878.jpg"
            alt="كتب ومذكرات دراسية مرتبة على المكتب"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#14201C]/85 via-[#14201C]/25 to-transparent flex flex-col justify-end p-6 text-white">
            <h2 className="font-display text-xl font-bold leading-snug mb-2">
              ماذا يفعل المعلم بمصادرك؟
            </h2>
            <p className="text-sm text-[#E5EBE8] leading-relaxed">
              يقرأ كل فصل أو صورة أو ملاحظة على حدة، ثم يدمجها كلها في ملخص واحد منظم مع أهم التعريفات والقوانين، ودرس جاهز بالصوت على سبورة الشرح.
            </p>
          </div>
        </div>
      </section>

      {/* Summary Output */}
      {result && (
        <section className="bg-white border border-[#E2E5E1] rounded-xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 pb-5 border-b border-[#ECEFEA]">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#55635D]">
                <span className="inline-flex items-center gap-1 text-[#0F5A42] font-medium">
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>تم التلخيص</span>
                </span>
                <span aria-hidden="true">·</span>
                <span>{result.grade}</span>
                <span aria-hidden="true">·</span>
                <span>{result.subject}</span>
                <span aria-hidden="true">·</span>
                <span>{result.fileName}</span>
              </div>
              <h2 className="font-display text-2xl font-bold text-[#14201C]">{result.title}</h2>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => launchChalkboard(result)}
                className="px-4 py-2.5 bg-[#0F5A42] text-white text-sm font-medium rounded-lg hover:bg-[#0B4533] transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Presentation className="w-4 h-4" aria-hidden="true" />
                <span>اشرح الملخص على السبورة</span>
              </button>
              <button
                type="button"
                onClick={() => onStartExamFromBook(result)}
                className="px-4 py-2.5 border border-[#E2E5E1] text-[#14201C] text-sm font-medium rounded-lg hover:bg-[#F6F7F5] transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
                <span>اختبرني في هذا الكتاب</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 space-y-6">
              <div>
                <h3 className="font-display text-lg font-bold text-[#14201C] mb-2.5">
                  الملخص الشامل
                </h3>
                <p className="text-[15px] text-[#2C3A35] leading-8 whitespace-pre-line">
                  {result.summary}
                </p>
              </div>

              {result.definitions.length > 0 && (
                <div>
                  <h3 className="font-display text-lg font-bold text-[#14201C] mb-3">
                    أهم التعريفات والقوانين
                  </h3>
                  <div className="divide-y divide-[#ECEFEA] border-t border-b border-[#ECEFEA]">
                    {result.definitions.map((def, idx) => (
                      <div key={idx} className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <div className="sm:col-span-4 text-sm font-semibold text-[#0F5A42]">
                          {def.term}
                        </div>
                        <div className="sm:col-span-8 text-sm text-[#32403B] leading-relaxed">
                          {def.definition}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="lg:col-span-5 space-y-3">
              <h3 className="font-display text-lg font-bold text-[#14201C]">النقاط الرئيسية</h3>
              <ul className="divide-y divide-[#ECEFEA]">
                {result.keyPoints.map((pt, idx) => (
                  <li key={idx} className="py-3 flex items-start gap-3">
                    <span className="font-mono text-xs text-[#0F5A42] mt-1 tabular-nums shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="text-sm text-[#2C3A35] leading-relaxed">{pt}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

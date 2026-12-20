import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  ChevronRight,
  ChevronLeft,
  Volume2,
  VolumeX,
  PenTool,
  Eraser,
  Send,
  Loader2,
  ClipboardCheck,
  Bookmark,
  Check,
  ArrowLeft,
  Plus,
} from 'lucide-react';
import type { BoardStep, ChalkboardLessonRecord } from '../types';
import { QUICK_TOPICS_BY_SUBJECT } from '../data/curriculum';

const STEP_TYPE_LABEL: Record<BoardStep['type'], string> = {
  concept: 'شرح الفكرة',
  formula: 'قانون ومعادلة',
  diagram: 'مخطط توضيحي',
  comparison: 'مقارنة',
  example: 'مثال محلول',
  summary: 'ملخص الدرس',
};

interface ChalkboardViewProps {
  grade: string;
  subject: string;
  lesson: ChalkboardLessonRecord;
  onLessonUpdate: (lesson: ChalkboardLessonRecord) => void;
  onSaveLesson: (lesson: ChalkboardLessonRecord) => Promise<boolean>;
  onStartExamFromLesson: (lesson: ChalkboardLessonRecord) => void;
  isSignedIn: boolean;
}

export function ChalkboardView({
  grade,
  subject,
  lesson,
  onLessonUpdate,
  onSaveLesson,
  onStartExamFromLesson,
  isSignedIn,
}: ChalkboardViewProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [audioMuted, setAudioMuted] = useState(false);
  const [voice, setVoice] = useState<'Charon' | 'Kore'>('Charon');
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [audioProgress, setAudioProgress] = useState(0);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [saving, setSaving] = useState(false);

  // New lesson generator state
  const [topicInput, setTopicInput] = useState('');
  const [generatingLesson, setGeneratingLesson] = useState(false);
  const [lessonError, setLessonError] = useState<string | null>(null);

  // Student live Q&A state
  const [questionInput, setQuestionInput] = useState('');
  const [askingTutor, setAskingTutor] = useState(false);

  // Interactive chalk drawing overlay state
  const [drawMode, setDrawMode] = useState(false);
  const [chalkColor, setChalkColor] = useState<'#F8FAF7' | '#E9B949' | '#7CC4FA'>('#E9B949');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);

  // Audio playback refs
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCacheRef = useRef<Map<string, string>>(new Map());
  const speechActiveRef = useRef(false);
  const autoAdvanceTimerRef = useRef<number | null>(null);

  const safeSteps = lesson.steps.length > 0 ? lesson.steps : [];
  const currentStep = safeSteps[Math.min(stepIndex, Math.max(0, safeSteps.length - 1))];
  const quickTopics = QUICK_TOPICS_BY_SUBJECT[subject] ?? [
    `أساسيات ${subject}`,
    `أهم قوانين ومفاهيم ${subject}`,
    `مراجعة شاملة في ${subject}`,
  ];

  // Reset step index when a completely new lesson loads
  useEffect(() => {
    setStepIndex(0);
    setAudioProgress(0);
    clearCanvas();
    stopPlayback();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.id]);

  // Clear drawing when changing step
  useEffect(() => {
    clearCanvas();
    setAudioProgress(0);
  }, [stepIndex]);

  const stopPlayback = useCallback(() => {
    if (autoAdvanceTimerRef.current) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    speechActiveRef.current = false;
    setIsPlaying(false);
    setIsLoadingAudio(false);
  }, []);

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, [stopPlayback]);

  // Update playback rate dynamically if audio is loaded
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  // Resize canvas to match chalkboard container
  useEffect(() => {
    const resizeCanvas = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width));
      canvas.height = Math.max(1, Math.floor(rect.height));
    };
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    return () => window.removeEventListener('resize', resizeCanvas);
  }, [stepIndex]);

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawMode || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    isDrawingRef.current = true;
    const pt = getCanvasPoint(e);
    ctx.strokeStyle = chalkColor;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawMode || !isDrawingRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const pt = getCanvasPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    isDrawingRef.current = false;
  };

  const speakWithBrowserFallback = useCallback(
    (text: string, onComplete: () => void) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setVoiceNotice('متصفحك لا يدعم القراءة الصوتية الاحتياطية.');
        setIsPlaying(false);
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'ar-EG';
      utterance.rate = playbackRate;
      const voices = window.speechSynthesis.getVoices();
      const arVoice = voices.find((v) => v.lang.startsWith('ar'));
      if (arVoice) utterance.voice = arVoice;

      utterance.onstart = () => {
        speechActiveRef.current = true;
        setIsPlaying(true);
        setAudioProgress(0.35);
      };
      utterance.onend = () => {
        speechActiveRef.current = false;
        setAudioProgress(1);
        setIsPlaying(false);
        onComplete();
      };
      utterance.onerror = () => {
        speechActiveRef.current = false;
        setIsPlaying(false);
      };
      window.speechSynthesis.speak(utterance);
    },
    [playbackRate]
  );

  const playStepAudio = useCallback(
    async (indexToPlay: number) => {
      const targetStep = safeSteps[indexToPlay];
      if (!targetStep) return;

      stopPlayback();
      setVoiceNotice(null);

      const finishHandler = () => {
        if (autoAdvance && indexToPlay < safeSteps.length - 1) {
          autoAdvanceTimerRef.current = window.setTimeout(() => {
            setStepIndex(indexToPlay + 1);
            void playStepAudio(indexToPlay + 1);
          }, 850);
        }
      };

      if (audioMuted) {
        setIsPlaying(true);
        setAudioProgress(0.5);
        autoAdvanceTimerRef.current = window.setTimeout(() => {
          setAudioProgress(1);
          setIsPlaying(false);
          finishHandler();
        }, 4500);
        return;
      }

      const textToRead = `${targetStep.title}. ${targetStep.narration}`;
      const cacheKey = `${voice}::${textToRead}`;

      const playAudioDataUrl = (dataUrl: string) => {
        if (!audioRef.current) {
          audioRef.current = new Audio();
        }
        const el = audioRef.current;
        el.src = dataUrl;
        el.playbackRate = playbackRate;
        el.onloadedmetadata = () => setAudioProgress(0.02);
        el.ontimeupdate = () => {
          if (el.duration > 0) {
            setAudioProgress(Math.min(1, el.currentTime / el.duration));
          }
        };
        el.onended = () => {
          setAudioProgress(1);
          setIsPlaying(false);
          finishHandler();
        };
        el.onerror = () => {
          setIsPlaying(false);
          setVoiceNotice('تم التحويل مؤقتاً لصوت المتصفح العربي.');
          speakWithBrowserFallback(textToRead, finishHandler);
        };
        el.play()
          .then(() => {
            setIsPlaying(true);
          })
          .catch(() => {
            setIsPlaying(false);
            setVoiceNotice('اضغط زر التشغيل لبدء صوت المعلم.');
          });
      };

      const cached = audioCacheRef.current.get(cacheKey);
      if (cached) {
        playAudioDataUrl(cached);
        return;
      }

      setIsLoadingAudio(true);
      try {
        const res = await fetch('/api/tutor/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: textToRead, voice }),
        });
        const data = await res.json();
        if (!res.ok || !data?.audioBase64) {
          throw new Error(data?.error || 'TTS failed');
        }
        const dataUrl = `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`;
        audioCacheRef.current.set(cacheKey, dataUrl);
        setIsLoadingAudio(false);
        playAudioDataUrl(dataUrl);
      } catch {
        setIsLoadingAudio(false);
        setVoiceNotice('استُخدم صوت المتصفح الاحتياطي لهذه الخطوة.');
        speakWithBrowserFallback(textToRead, finishHandler);
      }
    },
    [safeSteps, stopPlayback, audioMuted, voice, playbackRate, autoAdvance, speakWithBrowserFallback]
  );

  const handleTogglePlay = () => {
    if (isPlaying || isLoadingAudio) {
      stopPlayback();
      return;
    }
    void playStepAudio(stepIndex);
  };

  const handleGoStep = (nextIdx: number) => {
    const bounded = Math.max(0, Math.min(safeSteps.length - 1, nextIdx));
    const wasPlaying = isPlaying;
    stopPlayback();
    setStepIndex(bounded);
    if (wasPlaying) {
      window.setTimeout(() => void playStepAudio(bounded), 150);
    }
  };

  const handleGenerateLesson = async (customTopic?: string) => {
    const finalTopic = (customTopic ?? topicInput).trim();
    if (!finalTopic) return;
    setGeneratingLesson(true);
    setLessonError(null);
    stopPlayback();

    try {
      const res = await fetch('/api/tutor/lesson', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grade, subject, topic: finalTopic }),
      });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data?.steps)) {
        throw new Error(data?.error || 'تعذر تجهيز الدرس.');
      }
      const nextLesson: ChalkboardLessonRecord = {
        id: `lesson_gen_${Date.now()}`,
        title: data.title || finalTopic,
        grade,
        subject,
        topic: finalTopic,
        bookId: '',
        steps: data.steps,
        createdAtMs: Date.now(),
      };
      onLessonUpdate(nextLesson);
      setTopicInput('');
    } catch (err) {
      setLessonError(err instanceof Error ? err.message : 'حدث خطأ أثناء إعداد الدرس.');
    } finally {
      setGeneratingLesson(false);
    }
  };

  const handleAskTutor = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = questionInput.trim();
    if (!q || !currentStep) return;
    setAskingTutor(true);
    setLessonError(null);
    stopPlayback();

    try {
      const res = await fetch('/api/tutor/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grade,
          subject,
          lessonTitle: lesson.title,
          currentStepTitle: currentStep.title,
          question: q,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.step) {
        throw new Error(data?.error || 'تعذر الرد على السؤال حالياً.');
      }
      const updatedSteps = [...safeSteps, data.step as BoardStep];
      const nextIdx = updatedSteps.length - 1;
      onLessonUpdate({ ...lesson, steps: updatedSteps });
      setQuestionInput('');
      setStepIndex(nextIdx);
    } catch (err) {
      setLessonError(err instanceof Error ? err.message : 'تعذر إرسال سؤالك حالياً.');
    } finally {
      setAskingTutor(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    const ok = await onSaveLesson(lesson);
    setSaving(false);
    if (ok) {
      setSavedFeedback(true);
      window.setTimeout(() => setSavedFeedback(false), 2400);
    }
  };

  // Highlight active bullet roughly matched to audio progress
  const activeBulletIdx =
    isPlaying && currentStep?.boardPoints?.length
      ? Math.min(
          currentStep.boardPoints.length - 1,
          Math.floor(audioProgress * currentStep.boardPoints.length)
        )
      : -1;

  return (
    <div className="space-y-6">
      {/* Compact Editorial Lesson Header + Generator */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 bg-white border border-[#E2E5E1] rounded-xl p-6 flex flex-col justify-between gap-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#55635D]">
              <span>سبورة الشرح بالصوت والصورة</span>
              <span aria-hidden="true">·</span>
              <span>{lesson.grade}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#0F5A42] font-medium">{lesson.subject}</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#14201C] text-balance leading-snug">
              {lesson.title}
            </h1>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleGenerateLesson();
            }}
            className="flex flex-col sm:flex-row gap-2.5"
          >
            <input
              type="text"
              value={topicInput}
              onChange={(e) => setTopicInput(e.target.value)}
              placeholder={`اكتب أي درس في ${subject} ليشرحه المعلم على السبورة...`}
              className="flex-1 bg-[#F6F7F5] border border-[#E2E5E1] rounded-lg px-4 py-2.5 text-sm text-[#14201C] placeholder:text-[#74827B] focus:outline-none focus:border-[#0F5A42] transition-colors"
            />
            <button
              type="submit"
              disabled={generatingLesson || !topicInput.trim()}
              className="px-5 py-2.5 bg-[#0F5A42] text-white text-sm font-medium rounded-lg hover:bg-[#0B4533] disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {generatingLesson ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  جاري تجهيز الدرس
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  اشرح درساً جديداً
                </>
              )}
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#55635D]">
            <span>مقترحات سريعة:</span>
            {quickTopics.map((qt) => (
              <button
                key={qt}
                type="button"
                disabled={generatingLesson}
                onClick={() => void handleGenerateLesson(qt)}
                className="text-[#14201C] underline decoration-[#CBD3CE] underline-offset-4 hover:decoration-[#0F5A42] hover:text-[#0F5A42] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {qt}
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-4 relative rounded-xl overflow-hidden border border-[#E2E5E1] min-h-[170px] bg-[#113126]">
          <img
            src="/src/assets/images/hero_tutor_board_1797792030624.jpg"
            alt="سبورة الشرح الخشبية الخضراء"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0D251D]/90 via-[#0D251D]/35 to-transparent flex flex-col justify-end p-5 text-white">
            <p className="font-display text-base font-bold leading-snug">
              افهم الدرس بوضوح ثم اختبر نفسك مباشرة
            </p>
            <button
              type="button"
              onClick={() => onStartExamFromLesson(lesson)}
              className="mt-3 self-start flex items-center gap-2 text-xs font-medium text-[#E9B949] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>ابدأ امتحاناً على هذا الدرس</span>
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {lessonError && (
        <div
          role="alert"
          className="bg-[#FDF3F2] border border-[#E8C1BC] text-[#8E2B1E] rounded-lg px-4 py-3 text-sm"
        >
          {lessonError}
        </div>
      )}

      {/* Main Two-Zone Interactive Stage (65% Chalkboard / 35% Concept & Playback Deck) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Chalkboard Canvas Stage */}
        <div className="lg:col-span-8 space-y-3">
          <div className="rounded-2xl p-2 bg-[#6A4A33] shadow-lg">
            <div className="chalkboard-surface chalk-frame relative rounded-xl min-h-[430px] sm:min-h-[470px] overflow-hidden flex flex-col justify-between">
              {/* Top chalk bar */}
              <div className="relative z-20 flex items-center justify-between gap-4 px-6 py-4 border-b border-white/10">
                <div className="flex items-center gap-2.5 text-xs text-[#CFE1D9] min-w-0">
                  <span className="font-mono tabular-nums text-[#E9B949] shrink-0">
                    {String(stepIndex + 1).padStart(2, '0')} / {String(safeSteps.length).padStart(2, '0')}
                  </span>
                  <span aria-hidden="true" className="text-white/30">·</span>
                  <span className="truncate">
                    {currentStep ? STEP_TYPE_LABEL[currentStep.type] : 'الشرح'}
                  </span>
                </div>

                {/* Drawing toolbar */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setDrawMode((v) => !v)}
                    className={`px-3 py-1.5 text-xs rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                      drawMode
                        ? 'bg-[#E9B949] text-[#113126] font-semibold'
                        : 'text-[#E8F0EC] hover:bg-white/10'
                    }`}
                  >
                    <PenTool className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{drawMode ? 'إيقاف القلم' : 'قلم السبورة'}</span>
                  </button>
                  {drawMode && (
                    <>
                      {(['#E9B949', '#F8FAF7', '#7CC4FA'] as const).map((col) => (
                        <button
                          key={col}
                          type="button"
                          aria-label={`لون الطباشير ${col}`}
                          onClick={() => setChalkColor(col)}
                          className={`w-5 h-5 rounded-full border-2 cursor-pointer transition-transform ${
                            chalkColor === col ? 'border-white scale-110' : 'border-transparent opacity-70'
                          }`}
                          style={{ backgroundColor: col }}
                        />
                      ))}
                      <button
                        type="button"
                        onClick={clearCanvas}
                        aria-label="مسح الكتابة اليدوية"
                        className="p-1.5 text-[#E8F0EC] hover:bg-white/10 rounded-md cursor-pointer"
                      >
                        <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Dynamic Chalk Content */}
              {currentStep && (
                <div
                  key={currentStep.id}
                  className="chalk-step-enter relative z-10 flex-1 px-6 sm:px-9 py-6 flex flex-col justify-center gap-6"
                >
                  <h2 className="font-display text-2xl sm:text-[26px] font-bold text-[#F8FAF7] leading-snug text-balance">
                    {currentStep.title}
                  </h2>

                  {/* Formula Visual */}
                  {currentStep.formula && (
                    <div
                      dir="ltr"
                      className="rounded-xl border border-[#E9B949]/40 bg-[#0B231B]/70 px-6 py-5 text-center"
                    >
                      <div className="font-mono text-3xl sm:text-4xl font-semibold text-[#E9B949] tracking-wide">
                        {currentStep.formula}
                      </div>
                      {currentStep.formulaNote && (
                        <p className="mt-2 font-mono text-xs sm:text-sm text-[#CBE2D8]">
                          {currentStep.formulaNote}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Flow Diagram Visual */}
                  {currentStep.diagramNodes && currentStep.diagramNodes.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {currentStep.diagramNodes.map((node, idx) => (
                        <div key={idx} className="relative flex items-center">
                          <div className="w-full rounded-xl border border-[#7CC4FA]/40 bg-[#0C261E]/75 p-4 text-center">
                            <div className="font-mono text-[11px] text-[#7CC4FA] mb-1">
                              0{idx + 1}
                            </div>
                            <div className="font-display text-sm font-bold text-[#F8FAF7]">
                              {node.label}
                            </div>
                            {node.sublabel && (
                              <div className="text-xs text-[#C6DCD2] mt-1 leading-relaxed">
                                {node.sublabel}
                              </div>
                            )}
                          </div>
                          {idx < currentStep.diagramNodes!.length - 1 && (
                            <span
                              aria-hidden="true"
                              className="hidden lg:block absolute -left-2.5 text-[#E9B949] text-sm font-bold z-10"
                            >
                              ←
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Comparison Table Visual */}
                  {currentStep.comparisonRows && currentStep.comparisonRows.length > 0 && (
                    <div className="overflow-x-auto rounded-xl border border-white/15 bg-[#0C261E]/60">
                      <table className="w-full text-sm text-right">
                        <thead>
                          <tr className="border-b border-white/15 text-[#E9B949]">
                            <th className="py-3 px-4 font-semibold">وجه المقارنة</th>
                            <th className="py-3 px-4 font-semibold">
                              {currentStep.comparisonHeaders?.[0] || 'الأول'}
                            </th>
                            <th className="py-3 px-4 font-semibold">
                              {currentStep.comparisonHeaders?.[1] || 'الثاني'}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/10 text-[#ECF3EF]">
                          {currentStep.comparisonRows.map((row, rIdx) => (
                            <tr key={rIdx}>
                              <td className="py-2.5 px-4 text-[#C6DCD2] font-medium">
                                {row.criterion}
                              </td>
                              <td className="py-2.5 px-4">{row.rightValue}</td>
                              <td className="py-2.5 px-4">{row.leftValue}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Worked Example Visual */}
                  {currentStep.exampleProblem && (
                    <div className="space-y-3 rounded-xl border border-white/15 bg-[#0C261E]/70 p-5">
                      <div className="text-xs text-[#E9B949] font-medium">المثال المطلوب</div>
                      <p className="text-base text-[#F8FAF7] leading-relaxed">
                        {currentStep.exampleProblem}
                      </p>
                      {currentStep.exampleSolution && currentStep.exampleSolution.length > 0 && (
                        <div className="pt-3 border-t border-white/10 space-y-2">
                          <div className="text-xs text-[#7CC4FA] font-medium">خطوات الحل</div>
                          {currentStep.exampleSolution.map((sol, sIdx) => (
                            <div
                              key={sIdx}
                              className="flex items-start gap-2.5 text-sm text-[#ECF3EF]"
                            >
                              <span className="font-mono text-xs text-[#E9B949] mt-0.5 tabular-nums">
                                {sIdx + 1}.
                              </span>
                              <span className="leading-relaxed">{sol}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Core Chalk Bullet Points */}
                  {currentStep.boardPoints && currentStep.boardPoints.length > 0 && (
                    <ul className="space-y-3">
                      {currentStep.boardPoints.map((pt, bIdx) => {
                        const highlighted = bIdx === activeBulletIdx;
                        return (
                          <li
                            key={bIdx}
                            className={`flex items-start gap-3 px-3.5 py-2.5 rounded-lg transition-all duration-200 ${
                              highlighted
                                ? 'bg-white/10 text-white'
                                : 'text-[#E4EEE9]'
                            }`}
                          >
                            <span
                              className={`font-mono text-xs mt-1 shrink-0 tabular-nums ${
                                highlighted ? 'text-[#E9B949]' : 'text-[#84B5A1]'
                              }`}
                            >
                              0{bIdx + 1}
                            </span>
                            <span className="text-[15px] leading-relaxed">{pt}</span>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {/* Key Takeaway Strip */}
                  {currentStep.takeaway && (
                    <div className="pt-4 border-t border-white/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <p className="text-xs sm:text-sm text-[#F1D284] leading-relaxed">
                        <span className="font-semibold">خلاصة الفكرة: </span>
                        {currentStep.takeaway}
                      </p>
                      {currentStep.type === 'summary' && (
                        <button
                          type="button"
                          onClick={() => onStartExamFromLesson(lesson)}
                          className="px-4 py-2 bg-[#E9B949] text-[#113126] text-xs font-semibold rounded-lg hover:bg-[#F3C966] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>اختبر نفسك الآن</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Freehand Chalk Drawing Canvas Overlay */}
              <canvas
                ref={canvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerUp}
                className={`absolute inset-0 z-15 ${
                  drawMode ? 'cursor-crosshair pointer-events-auto' : 'pointer-events-none'
                }`}
              />

              {/* Bottom Audio Progress + Chalk Rail */}
              <div className="relative z-20 px-6 py-3.5 border-t border-white/10 bg-[#0B231B]/60 flex flex-col gap-2">
                <div className="w-full h-1 bg-white/15 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#E9B949] transition-all duration-150"
                    style={{ width: `${Math.round(audioProgress * 100)}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {/* Playback Controls */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleGoStep(stepIndex - 1)}
                      disabled={stepIndex === 0}
                      aria-label="الخطوة السابقة"
                      className="p-2 text-[#E8F0EC] hover:bg-white/10 disabled:opacity-30 rounded-lg transition-colors cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={handleTogglePlay}
                      className="px-4 py-2 bg-[#E9B949] text-[#113126] text-xs font-semibold rounded-lg hover:bg-[#F3C966] transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {isLoadingAudio ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          <span>جاري تحضير الصوت</span>
                        </>
                      ) : isPlaying ? (
                        <>
                          <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>إيقاف الشرح</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>اشرح بالصوت</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => void playStepAudio(stepIndex)}
                      aria-label="إعادة شرح الخطوة"
                      className="p-2 text-[#E8F0EC] hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleGoStep(stepIndex + 1)}
                      disabled={stepIndex >= safeSteps.length - 1}
                      aria-label="الخطوة التالية"
                      className="p-2 text-[#E8F0EC] hover:bg-white/10 disabled:opacity-30 rounded-lg transition-colors cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                    </button>

                    {/* Live Waveform Bars strictly when speaking */}
                    {isPlaying && (
                      <div className="hidden sm:flex items-center gap-0.5 h-4 ms-1" aria-hidden="true">
                        {[0, 120, 240, 80, 180].map((delay, i) => (
                          <span
                            key={i}
                            className="voice-wave-bar w-0.5 h-full bg-[#E9B949] rounded-full"
                            style={{ animationDelay: `${delay}ms` }}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Voice Options */}
                  <div className="flex items-center gap-3 text-xs text-[#CFE1D9]">
                    <button
                      type="button"
                      onClick={() => setAudioMuted((m) => !m)}
                      aria-label={audioMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
                      className="p-1.5 hover:bg-white/10 rounded-md transition-colors cursor-pointer"
                    >
                      {audioMuted ? (
                        <VolumeX className="w-4 h-4 text-[#F08A7B]" aria-hidden="true" />
                      ) : (
                        <Volume2 className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>

                    <select
                      value={voice}
                      onChange={(e) => setVoice(e.target.value === 'Kore' ? 'Kore' : 'Charon')}
                      aria-label="اختيار صوت المعلم"
                      className="bg-[#163F31] text-[#F8FAF7] border border-white/15 rounded-md px-2 py-1 text-xs focus:outline-none cursor-pointer"
                    >
                      <option value="Charon">صوت الأستاذ</option>
                      <option value="Kore">صوت الأستاذة</option>
                    </select>

                    <select
                      value={playbackRate}
                      onChange={(e) => setPlaybackRate(Number(e.target.value))}
                      aria-label="سرعة الشرح"
                      className="bg-[#163F31] text-[#F8FAF7] border border-white/15 rounded-md px-2 py-1 text-xs font-mono focus:outline-none cursor-pointer"
                    >
                      <option value={0.85}>0.85x</option>
                      <option value={1}>1x</option>
                      <option value={1.25}>1.25x</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {voiceNotice && (
            <p className="text-xs text-[#55635D] px-1">{voiceNotice}</p>
          )}

          {/* Ask the Tutor Live Box */}
          <form
            onSubmit={handleAskTutor}
            className="bg-white border border-[#E2E5E1] rounded-xl p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center"
          >
            <input
              type="text"
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              placeholder="اسأل المعلم عن أي نقطة غير واضحة وسيشرحها لك على السبورة فوراً..."
              className="flex-1 bg-[#F6F7F5] border border-[#E2E5E1] rounded-lg px-4 py-2.5 text-sm text-[#14201C] placeholder:text-[#74827B] focus:outline-none focus:border-[#0F5A42] transition-colors"
            />
            <button
              type="submit"
              disabled={askingTutor || !questionInput.trim()}
              className="px-4 py-2.5 bg-[#14201C] text-white text-sm font-medium rounded-lg hover:bg-[#0F5A42] disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {askingTutor ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>يكتب الرد...</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>اسأل المعلم</span>
                </>
              )}
            </button>
          </form>
        </div>

        {/* Side Concept & Steps Deck */}
        <aside className="lg:col-span-4 space-y-4">
          {/* Spoken Script / Teacher Voice Card */}
          <div className="bg-white border border-[#E2E5E1] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-display text-base font-bold text-[#14201C]">نص شرح المعلم</h3>
              <label className="flex items-center gap-1.5 text-xs text-[#55635D] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoAdvance}
                  onChange={(e) => setAutoAdvance(e.target.checked)}
                  className="accent-[#0F5A42]"
                />
                <span>انتقال تلقائي</span>
              </label>
            </div>
            <p className="text-sm text-[#32403B] leading-7">
              {currentStep?.narration || 'اختر خطوة لعرض نص الشرح.'}
            </p>
            <div className="pt-3 border-t border-[#ECEFEA] flex items-center gap-2">
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="flex-1 py-2 px-3 border border-[#E2E5E1] text-[#14201C] text-xs font-medium rounded-lg hover:bg-[#F6F7F5] transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                {savedFeedback ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#0F5A42]" aria-hidden="true" />
                    <span>تم الحفظ</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isSignedIn ? 'حفظ في مكتبتي' : 'حفظ الدرس'}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => onStartExamFromLesson(lesson)}
                className="flex-1 py-2 px-3 bg-[#0F5A42] text-white text-xs font-medium rounded-lg hover:bg-[#0B4533] transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>امتحان سريع</span>
              </button>
            </div>
          </div>

          {/* Steps Outline */}
          <div className="bg-white border border-[#E2E5E1] rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-base font-bold text-[#14201C]">خطوات السبورة</h3>
              <span className="text-xs text-[#55635D] font-mono tabular-nums">
                {safeSteps.length} خطوات
              </span>
            </div>
            <div className="divide-y divide-[#ECEFEA]">
              {safeSteps.map((step, idx) => {
                const active = idx === stepIndex;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => handleGoStep(idx)}
                    className={`w-full text-right py-3 px-2.5 -mx-2.5 rounded-lg transition-colors flex items-start gap-3 cursor-pointer ${
                      active ? 'bg-[#EEF4F1]' : 'hover:bg-[#F6F7F5]'
                    }`}
                  >
                    <span
                      className={`font-mono text-xs mt-0.5 tabular-nums shrink-0 ${
                        active ? 'text-[#0F5A42] font-semibold' : 'text-[#74827B]'
                      }`}
                    >
                      0{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div
                        className={`text-sm leading-snug ${
                          active ? 'text-[#0F5A42] font-semibold' : 'text-[#14201C] font-medium'
                        }`}
                      >
                        {step.title}
                      </div>
                      <div className="text-xs text-[#6B7973] mt-0.5">
                        {STEP_TYPE_LABEL[step.type]}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </section>
    </div>
  );
}

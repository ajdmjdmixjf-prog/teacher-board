import dotenv from 'dotenv';
dotenv.config();

import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.warn('Warning: GEMINI_API_KEY is not set in the environment.');
}

const ai = new GoogleGenAI({
  apiKey: apiKey || '',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta client for Gemini 3.8 TTS
const audioAi = new GoogleGenAI({
  apiKey: apiKey || '',
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const BOARD_STEP_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    type: {
      type: 'string',
      enum: ['concept', 'formula', 'diagram', 'comparison', 'example', 'summary'],
    },
    title: { type: 'string' },
    narration: {
      type: 'string',
      description: 'Natural warm Arabic spoken teacher script explaining this step aloud clearly (3-5 sentences).',
    },
    boardPoints: {
      type: 'array',
      items: { type: 'string' },
      description: '2 to 4 crisp bullet points to display on the chalkboard.',
    },
    formula: { type: 'string' },
    formulaNote: { type: 'string' },
    exampleProblem: { type: 'string' },
    exampleSolution: {
      type: 'array',
      items: { type: 'string' },
    },
    diagramNodes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          sublabel: { type: 'string' },
        },
        required: ['label'],
      },
    },
    comparisonHeaders: {
      type: 'array',
      items: { type: 'string' },
    },
    comparisonRows: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          criterion: { type: 'string' },
          rightValue: { type: 'string' },
          leftValue: { type: 'string' },
        },
        required: ['criterion', 'rightValue', 'leftValue'],
      },
    },
    takeaway: { type: 'string' },
  },
  required: ['id', 'type', 'title', 'narration', 'boardPoints'],
};

function parseJsonSafe<T>(text: string | undefined): T {
  const cleaned = (text ?? '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}

function sendApiError(res: Response, err: unknown, fallbackMessage: string) {
  const raw = err instanceof Error ? err.message : String(err);
  console.error('[API Error]', raw);
  const status = raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED') ? 429 : 500;
  res.status(status).json({
    error: status === 429 ? 'تم تجاوز حد الاستخدام مؤقتاً، يرجى المحاولة بعد قليل.' : fallbackMessage,
    details: raw.slice(0, 300),
  });
}

function validateString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
]);

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '45mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // 1. Generate a complete chalkboard lesson ("سبورة الشرح")
  app.post('/api/tutor/lesson', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: 'مفتاح GEMINI_API_KEY غير مُفعّل على الخادم.' });
      }

      const grade = validateString(req.body?.grade, 80);
      const subject = validateString(req.body?.subject, 80);
      const topic = validateString(req.body?.topic, 260);
      const bookContext = validateString(req.body?.bookContext, 8000);

      if (!grade || !subject || !topic) {
        return res.status(400).json({ error: 'يرجى تحديد السنة الدراسية والمادة وموضوع الدرس.' });
      }

      const systemInstruction = `أنت مدرس خصوصي عربي خبير وصبور تشرح على "سبورة الشرح" صوتاً وصورة.
أسلوبك دافئ، واضح، بسيط، ومشجع يناسب طالب في "${grade}" يدرس مادة "${subject}".
اجعل شرح كل خطوة (narration) سلساً وجاهزاً للقراءة الصوتية باللغة العربية الفصحى المبسطة القريبة من فهم الطلاب (بدون رموز غريبة أو نجوم أو ماركداون داخل narration).
نوّع في أنواع الخطوات بين concept و formula و diagram و comparison و example و summary لتكون السبورة تفاعلية وبصرية فعلاً.
أنشئ 5 إلى 6 خطوات متسلسلة ومنظمة من المقدمة حتى الملخص.`;

      const prompt = bookContext
        ? `الموضوع: ${topic}\nالسنة الدراسية: ${grade}\nالمادة: ${subject}\nاعتمد على هذا الملخص/النص من كتاب الطالب:\n${bookContext}`
        : `أنشئ درساً كاملاً وتفاعلياً على سبورة الشرح حول:\nالموضوع: ${topic}\nالسنة الدراسية: ${grade}\nالمادة: ${subject}`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              steps: {
                type: 'array',
                items: BOARD_STEP_SCHEMA,
              },
            },
            required: ['title', 'steps'],
          },
        },
      });

      const parsed = parseJsonSafe<{ title: string; steps: unknown[] }>(interaction.output_text);
      if (!parsed?.steps?.length) {
        return res.status(502).json({ error: 'لم يتمكن المعلم من تجهيز الدرس الآن، حاول مرة أخرى.' });
      }

      return res.json({
        title: parsed.title || topic,
        grade,
        subject,
        topic,
        steps: parsed.steps.slice(0, 12),
      });
    } catch (err) {
      return sendApiError(res, err, 'حدث خطأ أثناء إعداد الدرس على سبورة الشرح.');
    }
  });

  // 2. Answer a student question live on the chalkboard
  app.post('/api/tutor/ask', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: 'مفتاح GEMINI_API_KEY غير مُفعّل على الخادم.' });
      }

      const grade = validateString(req.body?.grade, 80);
      const subject = validateString(req.body?.subject, 80);
      const lessonTitle = validateString(req.body?.lessonTitle, 180);
      const currentStepTitle = validateString(req.body?.currentStepTitle, 180);
      const question = validateString(req.body?.question, 800);

      if (!question) {
        return res.status(400).json({ error: 'اكتب سؤالك أولاً ليقوم المعلم بشرحه.' });
      }

      const systemInstruction = `أنت مدرس خصوصي عربي تشرح على "سبورة الشرح" لطالب في "${grade}" يدرس "${subject}".
أجب عن سؤال الطالب بإضافة خطوة جديدة واضحة ومباشرة على السبورة، مع نص شرح صوتي طبيعي بدون رموز ماركداون داخل narration.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `الدرس الحالي: ${lessonTitle}\nالخطوة الحالية: ${currentStepTitle}\nسؤال الطالب: ${question}`,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: BOARD_STEP_SCHEMA,
        },
      });

      const step = parseJsonSafe<Record<string, unknown>>(interaction.output_text);
      return res.json({
        step: {
          ...step,
          id: `qa-${Date.now()}`,
        },
      });
    } catch (err) {
      return sendApiError(res, err, 'تعذر الرد على السؤال حالياً، حاول مرة أخرى.');
    }
  });

  // 3. Text-to-Speech (Arabic Teacher Voice via Gemini 3.8 Flash Lite TTS)
  app.post('/api/tutor/tts', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: 'مفتاح GEMINI_API_KEY غير مُفعّل على الخادم.' });
      }

      const text = validateString(req.body?.text, 2000);
      const voice = req.body?.voice === 'Kore' ? 'Kore' : 'Charon';

      if (!text) {
        return res.status(400).json({ error: 'لا يوجد نص لقراءته صوتياً.' });
      }

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text,
            annotations: [
              {
                type: 'speech_metadata',
                style: 'Warm, clear, encouraging Arabic private tutor explaining calmly on a chalkboard',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: 'ar-EG',
              voice,
            },
          ],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        return res.status(502).json({ error: 'تعذر توليد الصوت لهذه الخطوة.' });
      }

      return res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || 'audio/wav',
      });
    } catch (err) {
      return sendApiError(res, err, 'تعذر تشغيل صوت المعلم حالياً.');
    }
  });

  // 4. Upload Book / Page / Text and Summarize + Build Chalkboard Lesson
  app.post('/api/books/summarize', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: 'مفتاح GEMINI_API_KEY غير مُفعّل على الخادم.' });
      }

      const grade = validateString(req.body?.grade, 80);
      const subject = validateString(req.body?.subject, 80);
      const customTitle = validateString(req.body?.title, 160);
      const fileName = validateString(req.body?.fileName, 160) || 'محتوى-مرفوع';
      const rawText = validateString(req.body?.textContent, 30000);
      const fileBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64 : '';
      const mimeType = validateString(req.body?.mimeType, 80);

      if (!grade || !subject) {
        return res.status(400).json({ error: 'يرجى اختيار السنة الدراسية والمادة قبل رفع الكتاب.' });
      }

      const hasFile = Boolean(fileBase64 && mimeType && ALLOWED_MIME.has(mimeType));
      if (!hasFile && !rawText) {
        return res.status(400).json({ error: 'يرجى رفع ملف (PDF أو صورة أو نص) أو لصق نص الدرس.' });
      }

      if (hasFile && fileBase64.length > 18 * 1024 * 1024) {
        return res.status(413).json({ error: 'حجم الملف كبير جداً. الحد الأقصى هو 12 ميجابايت.' });
      }

      const sourceType: 'pdf' | 'image' | 'text' =
        hasFile && mimeType === 'application/pdf'
          ? 'pdf'
          : hasFile && mimeType.startsWith('image/')
          ? 'image'
          : 'text';

      const promptText = `أنت معلم خبير تساعد طالباً في "${grade}" بمادة "${subject}".
قم بتحليل وتلخيص محتوى الكتاب/الدرس المرفق بدقة ووضوح باللغة العربية:
1. ضع عنواناً مناسباً وواضحاً${customTitle ? ` (مقترح الطالب: ${customTitle})` : ''}.
2. اكتب ملخصاً شاملاً ومنسقاً يسهل مذاكرته قبل الامتحان (summary).
3. استخرج أهم النقاط والمفاهيم في قائمة نقاط مركزة (keyPoints، من 5 إلى 10 نقاط).
4. استخرج أهم التعريفات أو القوانين أو المصطلحات مع شرحها المبسط (definitions، من 3 إلى 8 عناصر).
5. حوّل المحتوى إلى 5 خطوات درس تفاعلي جاهزة للعرض والشرح بالصوت على "سبورة الشرح" (lessonSteps)، بحيث تحتوي كل خطوة على narration طبيعي ومناسب للنطق الصوتي بدون رموز ماركداون.
${rawText ? `\nالنص المرفق:\n${rawText}` : ''}`;

      const inputBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'document'; mime_type: string; data: string }
      > = [];

      if (hasFile && mimeType === 'application/pdf') {
        inputBlocks.push({ type: 'document', mime_type: 'application/pdf', data: fileBase64 });
      } else if (hasFile && mimeType.startsWith('image/')) {
        inputBlocks.push({ type: 'image', mime_type: mimeType, data: fileBase64 });
      }
      inputBlocks.push({ type: 'text', text: promptText });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: inputBlocks,
        system_instruction:
          'أنت خبير مناهج عربية تلخص الكتب المدرسية وتجهز دروساً بصرية وصوتية دقيقة دون اختراع معلومات غير مدعومة بالمحتوى المرفق.',
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              summary: { type: 'string' },
              keyPoints: { type: 'array', items: { type: 'string' } },
              definitions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    term: { type: 'string' },
                    definition: { type: 'string' },
                  },
                  required: ['term', 'definition'],
                },
              },
              lessonSteps: {
                type: 'array',
                items: BOARD_STEP_SCHEMA,
              },
            },
            required: ['title', 'summary', 'keyPoints', 'definitions', 'lessonSteps'],
          },
        },
      });

      const parsed = parseJsonSafe<{
        title: string;
        summary: string;
        keyPoints: string[];
        definitions: Array<{ term: string; definition: string }>;
        lessonSteps: unknown[];
      }>(interaction.output_text);

      return res.json({
        title: customTitle || parsed.title || 'ملخص الدرس',
        grade,
        subject,
        sourceType,
        fileName,
        summary: parsed.summary || '',
        keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints.slice(0, 18) : [],
        definitions: Array.isArray(parsed.definitions) ? parsed.definitions.slice(0, 18) : [],
        lessonSteps: Array.isArray(parsed.lessonSteps) ? parsed.lessonSteps.slice(0, 10) : [],
      });
    } catch (err) {
      return sendApiError(res, err, 'تعذر تلخيص الكتاب حالياً. تأكد من وضوح الملف وحاول مرة أخرى.');
    }
  });

  // 4b. Summarize a single source or chunk (used for multi-source & large-book processing)
  app.post('/api/books/summarize-chunk', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: 'مفتاح GEMINI_API_KEY غير مُفعّل على الخادم.' });
      }

      const grade = validateString(req.body?.grade, 80);
      const subject = validateString(req.body?.subject, 80);
      const sourceLabel = validateString(req.body?.sourceLabel, 160) || 'مصدر دراسي';
      const rawText = validateString(req.body?.textContent, 30000);
      const fileBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64 : '';
      const mimeType = validateString(req.body?.mimeType, 80);

      if (!grade || !subject) {
        return res.status(400).json({ error: 'يرجى تحديد السنة الدراسية والمادة.' });
      }

      const hasFile = Boolean(fileBase64 && mimeType && ALLOWED_MIME.has(mimeType));
      if (!hasFile && !rawText) {
        return res.status(400).json({ error: 'المصدر فارغ أو نوعه غير مدعوم.' });
      }

      if (hasFile && fileBase64.length > 26 * 1024 * 1024) {
        return res.status(413).json({
          error: `حجم المصدر "${sourceLabel}" أكبر من الحد المسموح به للجزء الواحد (18 ميجابايت). يرجى تقسيمه إلى فصول أصغر.`,
        });
      }

      const inputBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'document'; mime_type: string; data: string }
      > = [];

      if (hasFile && mimeType === 'application/pdf') {
        inputBlocks.push({ type: 'document', mime_type: 'application/pdf', data: fileBase64 });
      } else if (hasFile && mimeType.startsWith('image/')) {
        inputBlocks.push({ type: 'image', mime_type: mimeType, data: fileBase64 });
      }

      inputBlocks.push({
        type: 'text',
        text: `أنت معلم خبير تلخّص جزءاً من كتاب أو مصدراً دراسياً لطالب في "${grade}" بمادة "${subject}".
اسم المصدر: ${sourceLabel}
استخرج:
1. ملخصاً دقيقاً وواضحاً لهذا المصدر فقط (summary، من 120 إلى 350 كلمة).
2. أهم النقاط المركزية (keyPoints، من 3 إلى 6 نقاط).
3. أهم التعريفات أو القوانين المذكورة (definitions، حتى 5 عناصر).
${rawText ? `\nالنص:\n${rawText}` : ''}`,
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: inputBlocks,
        system_instruction:
          'لخّص بدقة ووضوح باللغة العربية بالاعتماد فقط على المحتوى المرفق دون اختراع معلومات غير موجودة.',
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              keyPoints: { type: 'array', items: { type: 'string' } },
              definitions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    term: { type: 'string' },
                    definition: { type: 'string' },
                  },
                  required: ['term', 'definition'],
                },
              },
            },
            required: ['summary', 'keyPoints', 'definitions'],
          },
        },
      });

      const parsed = parseJsonSafe<{
        summary: string;
        keyPoints: string[];
        definitions: Array<{ term: string; definition: string }>;
      }>(interaction.output_text);

      return res.json({
        sourceLabel,
        summary: parsed.summary || '',
        keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints.slice(0, 8) : [],
        definitions: Array.isArray(parsed.definitions) ? parsed.definitions.slice(0, 6) : [],
      });
    } catch (err) {
      return sendApiError(res, err, 'تعذر تلخيص أحد المصادر المرفقة.');
    }
  });

  // 4c. Merge multiple summarized sources into one unified study guide + chalkboard lesson
  app.post('/api/books/merge', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: 'مفتاح GEMINI_API_KEY غير مُفعّل على الخادم.' });
      }

      const grade = validateString(req.body?.grade, 80);
      const subject = validateString(req.body?.subject, 80);
      const customTitle = validateString(req.body?.title, 160);
      const chunks = Array.isArray(req.body?.chunks) ? req.body.chunks.slice(0, 20) : [];

      if (!grade || !subject || chunks.length === 0) {
        return res.status(400).json({ error: 'لا توجد ملخصات لدمجها.' });
      }

      const combinedText = chunks
        .map((c: Record<string, unknown>, i: number) => {
          const label = validateString(c?.sourceLabel, 120) || `مصدر ${i + 1}`;
          const sum = validateString(c?.summary, 2500);
          const pts = Array.isArray(c?.keyPoints)
            ? c.keyPoints.slice(0, 6).map((p) => `- ${validateString(p, 300)}`).join('\n')
            : '';
          const defs = Array.isArray(c?.definitions)
            ? c.definitions
                .slice(0, 5)
                .map((d: Record<string, unknown>) => `* ${validateString(d?.term, 80)}: ${validateString(d?.definition, 250)}`)
                .join('\n')
            : '';
          return `### ${label}\n${sum}\n${pts}\n${defs}`;
        })
        .join('\n\n')
        .slice(0, 35000);

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `لدينا ملخصات مجمّعة من عدة مصادر دراسية لطالب في "${grade}" بمادة "${subject}".
${customTitle ? `العنوان المقترح: ${customTitle}\n` : ''}
ادمجها جميعاً في ملخص واحد مترابط وسهل المذاكرة، دون تكرار:
1. عنوان جامع مناسب (title).
2. ملخص شامل منظم يربط كل المصادر (summary).
3. أهم النقاط الأساسية (keyPoints، من 6 إلى 12 نقطة).
4. أهم التعريفات والقوانين (definitions، من 4 إلى 10 عناصر).
5. 5 إلى 6 خطوات تفاعلية متسلسلة جاهزة للشرح بالصوت على "سبورة الشرح" (lessonSteps، مع narration عربي طبيعي بدون رموز ماركداون).

ملخصات المصادر:
${combinedText}`,
        system_instruction:
          'أنت خبير مناهج عربية تدمج عدة كتب ومصادر في دليل مذاكرة واحد ودرس سبورة تفاعلي متسلسل.',
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              summary: { type: 'string' },
              keyPoints: { type: 'array', items: { type: 'string' } },
              definitions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    term: { type: 'string' },
                    definition: { type: 'string' },
                  },
                  required: ['term', 'definition'],
                },
              },
              lessonSteps: {
                type: 'array',
                items: BOARD_STEP_SCHEMA,
              },
            },
            required: ['title', 'summary', 'keyPoints', 'definitions', 'lessonSteps'],
          },
        },
      });

      const parsed = parseJsonSafe<{
        title: string;
        summary: string;
        keyPoints: string[];
        definitions: Array<{ term: string; definition: string }>;
        lessonSteps: unknown[];
      }>(interaction.output_text);

      return res.json({
        title: customTitle || parsed.title || `ملخص ${subject}`,
        grade,
        subject,
        summary: parsed.summary || '',
        keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints.slice(0, 18) : [],
        definitions: Array.isArray(parsed.definitions) ? parsed.definitions.slice(0, 18) : [],
        lessonSteps: Array.isArray(parsed.lessonSteps) ? parsed.lessonSteps.slice(0, 10) : [],
      });
    } catch (err) {
      return sendApiError(res, err, 'تعذر دمج المصادر في ملخص واحد حالياً.');
    }
  });

  // 5. Generate tailored exam ("الامتحانات")
  app.post('/api/exams/generate', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: 'مفتاح GEMINI_API_KEY غير مُفعّل على الخادم.' });
      }

      const grade = validateString(req.body?.grade, 80);
      const subject = validateString(req.body?.subject, 80);
      const topic = validateString(req.body?.topic, 260);
      const bookSummary = validateString(req.body?.bookSummary, 8000);
      const allowedDifficulties = new Set([
        'foundation',
        'easy',
        'medium',
        'hard',
        'expert',
        'olympiad',
      ]);
      const difficulty =
        typeof req.body?.difficulty === 'string' && allowedDifficulties.has(req.body.difficulty)
          ? req.body.difficulty
          : 'medium';
      const count = Math.max(3, Math.min(12, Number(req.body?.count) || 6));

      if (!grade || !subject) {
        return res.status(400).json({ error: 'يرجى تحديد السنة الدراسية والمادة للامتحان.' });
      }

      const diffMap: Record<string, string> = {
        foundation: 'تأسيسي جداً ومباشر لقياس المفاهيم والتعريفات الأولى فقط بلغة شديدة الوضوح',
        easy: 'سهل لقياس الفهم العام والاستيعاب المباشر لأفكار الدرس',
        medium: 'متوسط ومتوازن مطابق لمستوى الامتحانات المدرسية الرسمية',
        hard: 'متقدم يتطلب تطبيق القوانين وربط أكثر من فكرة وحل مشكلات متنوعة',
        expert: 'فائق ومستويات تفكير عليا يتطلب تحليلاً دقيقاً واستنتاجاً وتمييزاً بين الفخاخ الشائعة',
        olympiad: 'تحدي الأوائل والأولمبياد: أصعب مستوى ممكن بأفكار غير تقليدية ومسائل عميقة تتطلب إبداعاً وتحليلاً مركباً',
      };
      const diffLabel = diffMap[difficulty] || diffMap.medium;

      const prompt = `أنشئ امتحاناً تفاعلياً مكوناً من ${count} أسئلة باللغة العربية:
السنة الدراسية: ${grade}
المادة: ${subject}
مستوى الصعوبة: ${diffLabel}
${topic ? `الموضوع: ${topic}` : ''}
${bookSummary ? `اعتمد أساساً على هذا الملخص/الكتاب:\n${bookSummary}` : ''}
امزج بين أسئلة اختيار من متعدد (mcq بأربعة خيارات واضحة) وأسئلة صح أو خطأ (true_false بخيارين فقط هما: ["صح", "خطأ"]).
قدّم لكل سؤال شرحاً تعليمياً موجزاً وواضحاً للإجابة الصحيحة (explanation).`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction:
          'أنت أستاذ متخصص في وضع الامتحانات التعليمية الدقيقة باللغة العربية. تأكد أن correctIndex يطابق تماماً فهرس الإجابة الصحيحة داخل options (يبدأ من 0).',
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              questions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    prompt: { type: 'string' },
                    type: { type: 'string', enum: ['mcq', 'true_false'] },
                    options: { type: 'array', items: { type: 'string' } },
                    correctIndex: { type: 'integer' },
                    explanation: { type: 'string' },
                  },
                  required: ['id', 'prompt', 'type', 'options', 'correctIndex', 'explanation'],
                },
              },
            },
            required: ['title', 'questions'],
          },
        },
      });

      const parsed = parseJsonSafe<{
        title: string;
        questions: Array<{
          id: string;
          prompt: string;
          type: 'mcq' | 'true_false';
          options: string[];
          correctIndex: number;
          explanation: string;
        }>;
      }>(interaction.output_text);

      const cleanQuestions = (parsed.questions || []).slice(0, count).map((q, idx) => {
        const opts = q.type === 'true_false' ? ['صح', 'خطأ'] : q.options.slice(0, 4);
        const safeIndex =
          Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < opts.length
            ? q.correctIndex
            : 0;
        return {
          id: q.id || `q-${idx + 1}`,
          prompt: q.prompt,
          type: q.type === 'true_false' ? 'true_false' : 'mcq',
          options: opts,
          correctIndex: safeIndex,
          explanation: q.explanation,
        };
      });

      return res.json({
        title: parsed.title || `اختبار ${subject} — ${grade}`,
        grade,
        subject,
        difficulty,
        questions: cleanQuestions,
      });
    } catch (err) {
      return sendApiError(res, err, 'تعذر إنشاء الامتحان حالياً، حاول مرة أخرى.');
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${port}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

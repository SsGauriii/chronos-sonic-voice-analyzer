import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_MIME_TYPES = new Set([
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/mpeg',
  'audio/mp3',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
  'audio/flac',
]);

const MAX_AUDIO_BYTES = 8 * 1024 * 1024; // 8 MB decoded binary limit

const EMOTION_KEYS = ['Happy', 'Sad', 'Angry', 'Neutral', 'Calm'] as const;
type EmotionKey = (typeof EMOTION_KEYS)[number];

interface RawModelPrediction {
  isSpeech: boolean;
  gender: 'male' | 'female';
  genderConfidence: number;
  estimatedAgeYears: number;
  emotion: EmotionKey;
  emotionScores: Record<EmotionKey, number>;
  acousticNotes: string;
}

interface AcousticHints {
  durationSec?: number;
  f0MedianHz?: number;
  f0StdHz?: number;
  spectralCentroidHz?: number;
  rmsMean?: number;
  zcrMean?: number;
}

let cachedAi: GoogleGenAI | null = null;
let cachedAudioAi: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw Object.assign(new Error('Gemini API key is not configured on the server. Check Settings > Secrets.'), {
      statusCode: 500,
    });
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAi;
}

function getAudioClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw Object.assign(new Error('Gemini API key is not configured on the server. Check Settings > Secrets.'), {
      statusCode: 500,
    });
  }
  if (!cachedAudioAi) {
    cachedAudioAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAudioAi;
}

const SAMPLE_VOICE_PRESETS: Record<
  'female' | 'male_young' | 'male_senior',
  { fileName: string; voice: string; style: string; text: string }
> = {
  female: {
    fileName: 'sample_female_voice.wav',
    voice: 'Kore',
    style: 'Young woman in her mid twenties, clear bright female voice, friendly',
    text: 'Hi there, I am calling to check on my appointment for tomorrow morning.',
  },
  male_young: {
    fileName: 'sample_male_young.wav',
    voice: 'Puck',
    style: 'Young energetic man in his mid twenties, fast crisp articulation',
    text: 'Hey everyone, I just finished my college exams and I am heading to the gym!',
  },
  male_senior: {
    fileName: 'sample_male_senior.wav',
    voice: 'Charon',
    style: 'Elderly 74-year-old grandfather with a slightly raspy, slow, warm reflective voice',
    text: 'Well now, back in nineteen seventy-two, my grandchildren loved to hear these old stories.',
  },
};

const sampleAudioCache = new Map<string, string>();

function normalizeMimeType(raw: string): string {
  const base = raw.split(';')[0].trim().toLowerCase();
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/m4a') return 'audio/mp4';
  return base;
}

function sanitizeNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function normalizeScores(raw: Partial<Record<EmotionKey, number>> | undefined, dominant: EmotionKey) {
  const out: Record<EmotionKey, number> = {
    Happy: 0,
    Sad: 0,
    Angry: 0,
    Neutral: 0,
    Calm: 0,
  };
  let sum = 0;
  for (const k of EMOTION_KEYS) {
    const val = sanitizeNumber(raw?.[k], 10, 0, 100);
    out[k] = val;
    sum += val;
  }
  if (sum <= 0) {
    out[dominant] = 100;
    return out;
  }
  // Normalize to sum to 100 with 1 decimal precision
  for (const k of EMOTION_KEYS) {
    out[k] = Math.round((out[k] / sum) * 1000) / 10;
  }
  return out;
}

async function createWithRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      const retryable = status === 503 || status === 500;
      if (!retryable || attempt >= maxRetries) {
        throw err;
      }
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
    }
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '14mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/sample-voice/:preset', async (req: Request, res: Response) => {
    const presetKey = req.params.preset as keyof typeof SAMPLE_VOICE_PRESETS;
    const preset = SAMPLE_VOICE_PRESETS[presetKey];
    if (!preset) {
      res.status(400).json({ error: 'Unknown sample preset. Use female, male_young, or male_senior.' });
      return;
    }

    try {
      const cached = sampleAudioCache.get(presetKey);
      if (cached) {
        res.json({ audioBase64: cached, mimeType: 'audio/wav', fileName: preset.fileName });
        return;
      }

      const audioAi = getAudioClient();
      const synth = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: preset.text,
            annotations: [{ type: 'speech_metadata', style: preset.style }],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: 'en-US', voice: preset.voice }],
        },
        store: false,
      });

      const base64 = synth.output_audio?.data;
      if (!base64) {
        res.status(502).json({ error: 'Could not generate sample voice audio.' });
        return;
      }
      sampleAudioCache.set(presetKey, base64);
      res.json({
        audioBase64: base64,
        mimeType: synth.output_audio?.mime_type || 'audio/wav',
        fileName: preset.fileName,
      });
    } catch (err: unknown) {
      const e = err as { status?: number; statusCode?: number; message?: string };
      console.error('[sample-voice]', e.status ?? e.statusCode, e.message);
      res.status(500).json({ error: 'Unable to generate sample voice right now. Please upload or record a clip.' });
    }
  });

  app.post('/api/analyze-audio', async (req: Request, res: Response) => {
    try {
      const { audioBase64, mimeType, features } = req.body ?? {};

      if (typeof audioBase64 !== 'string' || audioBase64.trim().length < 64) {
        res.status(400).json({ error: 'Please provide a valid audio clip before analyzing.' });
        return;
      }

      if (typeof mimeType !== 'string' || !ALLOWED_MIME_TYPES.has(mimeType.split(';')[0].trim().toLowerCase())) {
        res.status(400).json({ error: 'Unsupported audio format. Upload a .wav, .mp3, .ogg, .flac, .m4a, or .webm file.' });
        return;
      }

      const cleanedBase64 = audioBase64.replace(/^data:audio\/[^;]+;base64,/, '').trim();
      const approxBytes = Math.floor((cleanedBase64.length * 3) / 4);
      if (approxBytes > MAX_AUDIO_BYTES) {
        res.status(413).json({ error: 'Audio file is too large. Please upload a voice note under 8 MB.' });
        return;
      }

      const hints: AcousticHints = {
        durationSec: sanitizeNumber((features as AcousticHints | undefined)?.durationSec, 0, 0, 120),
        f0MedianHz: sanitizeNumber((features as AcousticHints | undefined)?.f0MedianHz, 0, 0, 1000),
        f0StdHz: sanitizeNumber((features as AcousticHints | undefined)?.f0StdHz, 0, 0, 500),
        spectralCentroidHz: sanitizeNumber((features as AcousticHints | undefined)?.spectralCentroidHz, 0, 0, 20000),
        rmsMean: sanitizeNumber((features as AcousticHints | undefined)?.rmsMean, 0, 0, 2),
        zcrMean: sanitizeNumber((features as AcousticHints | undefined)?.zcrMean, 0, 0, 1),
      };

      const normalizedMime = normalizeMimeType(mimeType);
      const ai = getGeminiClient();

      const durationLabel = hints.durationSec && hints.durationSec > 0 ? `${hints.durationSec.toFixed(1)} s` : 'unknown';

      const prompt = [
        `Listen carefully to the actual attached audio recording (duration: ${durationLabel}).`,
        'Rely primarily on the real sound of the voice (vocal tract resonance, formants, pitch, articulation, and cadence). Do not guess from metadata.',
        '',
        'Evaluate:',
        '1. isSpeech: true ONLY if spoken human words are clearly audible. Set false for silence, pure tones, hums, music, or background noise without spoken words.',
        '2. gender: Carefully distinguish "female" vs "male" from vocal tract resonance, formant brightness, and fundamental pitch (typical adult female ~165-260 Hz, typical adult male ~85-155 Hz). Never default to "male" if the speaker sounds female, and never default to "female" if the speaker sounds male. Provide genderConfidence (0.5 to 0.99).',
        '3. estimatedAgeYears: Estimate integer years (12 to 95). Do NOT default to 35. Listen closely to vocal aging cues: bright/fast/crisp articulation suggests 18-32; settled mature adult voice suggests 35-55; slower cadence, vocal tremor, raspiness, breathiness, or reduced tension suggests 62-85.',
        '4. emotion: Classify as exactly one of Happy, Sad, Angry, Neutral, Calm, with scores (0-100) across all five emotions in emotionScores.',
        '5. acousticNotes: One concise sentence (max 18 words) summarizing pitch, gender, age cues, and tone.',
      ].join('\n');

      const interaction = await createWithRetry(() =>
        ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          system_instruction:
            'You are a careful acoustic voice analysis engine. Accurately distinguish both female and male speakers and calibrate age from vocal acoustics.',
          input: [
            {
              type: 'audio',
              mime_type: normalizedMime,
              data: cleanedBase64,
            },
            {
              type: 'text',
              text: prompt,
            },
          ],
          generation_config: {
            thinking_level: 'low',
          },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                isSpeech: { type: 'boolean' },
                gender: { type: 'string', enum: ['female', 'male'] },
                genderConfidence: { type: 'number' },
                estimatedAgeYears: { type: 'integer' },
                emotion: { type: 'string', enum: ['Happy', 'Sad', 'Angry', 'Neutral', 'Calm'] },
                emotionScores: {
                  type: 'object',
                  properties: {
                    Happy: { type: 'number' },
                    Sad: { type: 'number' },
                    Angry: { type: 'number' },
                    Neutral: { type: 'number' },
                    Calm: { type: 'number' },
                  },
                  required: ['Happy', 'Sad', 'Angry', 'Neutral', 'Calm'],
                },
                acousticNotes: { type: 'string' },
              },
              required: [
                'isSpeech',
                'gender',
                'genderConfidence',
                'estimatedAgeYears',
                'emotion',
                'emotionScores',
                'acousticNotes',
              ],
            },
          },
        }),
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Voice analysis returned an empty result. Please try again with a clearer clip.' });
        return;
      }

      const parsed = JSON.parse(rawText) as Partial<RawModelPrediction>;

      if (!parsed.isSpeech) {
        res.json({
          status: 'no_speech',
          gender: 'Unknown',
          genderConfidence: 0,
          message: 'No clear human speech detected. Upload or record a clear voice note.',
          acousticNotes: typeof parsed.acousticNotes === 'string' ? parsed.acousticNotes.slice(0, 180) : undefined,
        });
        return;
      }

      const genderConfidence = Math.round(sanitizeNumber(parsed.genderConfidence, 0.82, 0.5, 0.99) * 1000) / 10;
      const acousticNotes = typeof parsed.acousticNotes === 'string' ? parsed.acousticNotes.slice(0, 200) : '';

      // STAGE 1 — Gender Gatekeeper (strict server-side halt if female)
      if (parsed.gender === 'female') {
        res.json({
          status: 'rejected_female',
          gender: 'Female',
          genderConfidence,
          message: 'Upload male voice.',
        });
        return;
      }

      // STAGE 2 — Age Estimation (male speakers only)
      const ageYears = Math.round(sanitizeNumber(parsed.estimatedAgeYears, 34, 12, 95));

      if (ageYears <= 60) {
        res.json({
          status: 'male_standard',
          gender: 'Male',
          genderConfidence,
          ageYears,
          isSenior: false,
          message: `Detected Age: ${ageYears} years`,
        });
        return;
      }

      // STAGE 3 — Emotion Recognition (Senior Citizens > 60 only)
      const dominantEmotion: EmotionKey = EMOTION_KEYS.includes(parsed.emotion as EmotionKey)
        ? (parsed.emotion as EmotionKey)
        : 'Neutral';
      const emotionScores = normalizeScores(parsed.emotionScores, dominantEmotion);

      res.json({
        status: 'male_senior',
        gender: 'Male',
        genderConfidence,
        ageYears,
        isSenior: true,
        emotion: dominantEmotion,
        emotionScores,
        message: `Senior Citizen Status Confirmed — Age: ${ageYears} years`,
        acousticNotes,
      });
    } catch (err: unknown) {
      const e = err as { status?: number; statusCode?: number; message?: string };
      const code = e.statusCode ?? e.status ?? 500;
      let message = 'Unable to analyze audio right now. Please try again.';

      if (code === 403 || code === 401 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(e.message ?? '')) {
        message = 'API key is invalid or unauthorized. Please verify your key in Settings > Secrets.';
      } else if (code === 429 || /RESOURCE_EXHAUSTED/i.test(e.message ?? '')) {
        message = 'Analysis quota limit reached. Please wait briefly or check your key quota in Settings > Secrets.';
      } else if (e.statusCode === 500 && e.message) {
        message = e.message;
      }

      console.error('[analyze-audio]', code, e.message);
      res.status(code >= 400 && code < 600 ? code : 500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Chronos-Sonic server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Chronos-Sonic server:', err);
  process.exit(1);
});

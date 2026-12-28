import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Square,
  Upload,
} from 'lucide-react';
import { CrtMonitor } from './components/CrtMonitor';
import { OscilloscopeCanvas } from './components/OscilloscopeCanvas';
import { ResultPanel } from './components/ResultPanel';
import type { AnalysisResponse, CrtLogEntry, LoadedAudio } from './types/telemetry';
import {
  audioBufferToCompactWav,
  blobToBase64,
  decodeAudioBlob,
  encodeWavBlob,
  formatDuration,
} from './utils/audioDsp';

function nowStamp(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

const INITIAL_LOGS: CrtLogEntry[] = [
  { id: 1, timestamp: '00:00:00', text: 'CHRONOS-SONIC STUDIO LAB READY', tone: 'green' },
  { id: 2, timestamp: '00:00:00', text: 'STAGE 1 GATEKEEPER: STANDBY', tone: 'dim' },
  { id: 3, timestamp: '00:00:00', text: 'AWAITING TAPE UPLOAD OR LIVE MIC CAPTURE...', tone: 'cyan' },
];

export default function App() {
  const [loadedAudio, setLoadedAudio] = useState<LoadedAudio | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [liveSamples, setLiveSamples] = useState<number[]>([]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackProgress, setPlaybackProgress] = useState(0);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [loadingPreset, setLoadingPreset] = useState<'female' | 'male_young' | 'male_senior' | null>(null);
  const [result, setResult] = useState<AnalysisResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<CrtLogEntry[]>(INITIAL_LOGS);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const logIdRef = useRef(10);

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordCtxRef = useRef<AudioContext | null>(null);
  const scriptNodeRef = useRef<ScriptProcessorNode | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartRef = useRef<number>(0);

  const appendLog = useCallback((text: string, tone: CrtLogEntry['tone'] = 'green') => {
    logIdRef.current += 1;
    const entry: CrtLogEntry = { id: logIdRef.current, timestamp: nowStamp(), text, tone };
    setLogs((prev) => [...prev.slice(-30), entry]);
  }, []);

  const stopPlayback = useCallback(() => {
    const el = audioElRef.current;
    if (el) {
      el.pause();
      el.currentTime = 0;
    }
    setIsPlaying(false);
    setPlaybackProgress(0);
  }, []);

  useEffect(() => {
    return () => {
      if (loadedAudio?.objectUrl) {
        URL.revokeObjectURL(loadedAudio.objectUrl);
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      recordCtxRef.current?.close().catch(() => undefined);
    };
  }, [loadedAudio?.objectUrl]);

  const runPipeline = useCallback(
    async (audio: LoadedAudio) => {
      setIsAnalyzing(true);
      setResult(null);
      setError(null);
      setLogs([]);

      appendLog(`TAPE LOADED: ${audio.fileName}`, 'cyan');
      appendLog(
        `SCANNING FREQUENCY... F0=${audio.features.f0MedianHz > 0 ? `${audio.features.f0MedianHz.toFixed(1)} Hz` : 'UNVOICED'} | SR=${audio.features.sampleRate} Hz`,
        'green',
      );
      appendLog('STAGE 1: EVALUATING GENDER GATEKEEPER...', 'amber');

      try {
        // Send compact 16kHz mono WAV (max 10s) for near-instant analysis while preserving local playback quality
        const compactWav = audioBufferToCompactWav(audio.audioBuffer, 16000, 10);
        const audioBase64 = await blobToBase64(compactWav);
        const resp = await fetch('/api/analyze-audio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64,
            mimeType: 'audio/wav',
            features: {
              durationSec: audio.features.durationSec,
              f0MedianHz: audio.features.f0MedianHz,
              f0StdHz: audio.features.f0StdHz,
              spectralCentroidHz: audio.features.spectralCentroidHz,
              rmsMean: audio.features.rmsMean,
              zcrMean: audio.features.zcrMean,
            },
          }),
        });

        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data?.error || 'Voice analysis request failed.');
        }

        const analysis = data as AnalysisResponse;
        setResult(analysis);

        if (analysis.status === 'no_speech') {
          appendLog('NO CLEAR SPEECH DETECTED — CHECK MIC OR FILE', 'amber');
          return;
        }

        if (analysis.status === 'rejected_female') {
          appendLog(`GENDER DETECTED: FEMALE (${analysis.genderConfidence.toFixed(1)}%)`, 'red');
          appendLog('GATEKEEPER ALERT: UPLOAD MALE VOICE.', 'red');
          appendLog('STAGES 2 & 3 HALTED.', 'dim');
          return;
        }

        appendLog(`GENDER VERIFIED: MALE (${analysis.genderConfidence.toFixed(1)}%)`, 'green');
        appendLog('CALCULATING AGE...', 'cyan');
        appendLog(`DETECTED AGE: ${analysis.ageYears} YEARS`, 'cyan');

        if (analysis.status === 'male_standard') {
          appendLog('AGE <= 60 — EMOTION RECOGNITION BYPASSED.', 'dim');
          return;
        }

        appendLog('SENIOR CITIZEN STATUS CONFIRMED (> 60 YRS)', 'gold');
        appendLog('STAGE 3: ANALYZING VOCAL PROSODY & EMOTION...', 'gold');
        appendLog(`EMOTION CLASSIFIED: ${(analysis.emotion ?? 'Neutral').toUpperCase()}`, 'gold');
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to complete audio analysis.';
        setError(msg);
        appendLog(`ERROR: ${msg}`, 'red');
      } finally {
        setIsAnalyzing(false);
      }
    },
    [appendLog],
  );

  const handleAudioBlob = useCallback(
    async (blob: Blob, fileName: string, mimeType?: string) => {
      stopPlayback();
      setError(null);
      setResult(null);

      try {
        const decoded = await decodeAudioBlob(blob, fileName, mimeType);
        setLoadedAudio((prev) => {
          if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
          return decoded;
        });
        await runPipeline(decoded);
      } catch {
        const msg = 'Could not decode that audio file. Please try a standard .wav, .mp3, .ogg, or .m4a voice note.';
        setError(msg);
        appendLog(`DECODE ERROR: ${msg}`, 'red');
      }
    },
    [appendLog, runPipeline, stopPlayback],
  );

  const handleLoadSample = useCallback(
    async (preset: 'female' | 'male_young' | 'male_senior') => {
      if (isRecording || isAnalyzing || loadingPreset) return;
      setLoadingPreset(preset);
      setError(null);
      setResult(null);
      try {
        const resp = await fetch(`/api/sample-voice/${preset}`);
        const data = await resp.json();
        if (!resp.ok || !data?.audioBase64) {
          throw new Error(data?.error || 'Could not load sample voice.');
        }
        const binary = atob(data.audioBase64 as string);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const blob = new Blob([bytes], { type: (data.mimeType as string) || 'audio/wav' });
        await handleAudioBlob(blob, (data.fileName as string) || `${preset}.wav`, 'audio/wav');
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to load sample voice.';
        setError(msg);
        appendLog(`ERROR: ${msg}`, 'red');
      } finally {
        setLoadingPreset(null);
      }
    },
    [appendLog, handleAudioBlob, isAnalyzing, isRecording, loadingPreset],
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setError('Audio file exceeds 8 MB limit. Please trim or compress the voice note.');
      return;
    }
    void handleAudioBlob(file, file.name, file.type || 'audio/wav');
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('audio/') && !/\.(wav|mp3|ogg|flac|m4a|webm)$/i.test(file.name)) {
      setError('Please drop a valid audio file (.wav, .mp3, .ogg, .flac, or .m4a).');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('Audio file exceeds 8 MB limit. Please trim or compress the voice note.');
      return;
    }
    void handleAudioBlob(file, file.name, file.type || 'audio/wav');
  };

  const stopRecording = useCallback(() => {
    if (!isRecording) return;
    setIsRecording(false);
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    scriptNodeRef.current?.disconnect();
    scriptNodeRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;

    const sampleRate = recordCtxRef.current?.sampleRate ?? 44100;
    recordCtxRef.current?.close().catch(() => undefined);
    recordCtxRef.current = null;

    const chunks = pcmChunksRef.current;
    pcmChunksRef.current = [];
    setLiveSamples([]);

    if (chunks.length === 0) {
      setError('No audio captured from microphone.');
      return;
    }

    const wavBlob = encodeWavBlob(chunks, sampleRate);
    void handleAudioBlob(wavBlob, `live_recording_${Date.now()}.wav`, 'audio/wav');
  }, [handleAudioBlob, isRecording]);

  const startRecording = async () => {
    if (isRecording || isAnalyzing) return;
    stopPlayback();
    setError(null);
    setResult(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone recording is not supported in this browser. Upload a .wav or .mp3 file instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      recordCtxRef.current = ctx;

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(2048, 1, 1);
      scriptNodeRef.current = processor;
      pcmChunksRef.current = [];

      processor.onaudioprocess = (event) => {
        const input = event.inputBuffer.getChannelData(0);
        const copy = new Float32Array(input.length);
        copy.set(input);
        pcmChunksRef.current.push(copy);

        const step = Math.max(1, Math.floor(input.length / 96));
        const trace: number[] = [];
        for (let i = 0; i < input.length; i += step) {
          trace.push(input[i]);
        }
        setLiveSamples(trace);
      };

      const muteGain = ctx.createGain();
      muteGain.gain.value = 0;

      source.connect(processor);
      processor.connect(muteGain);
      muteGain.connect(ctx.destination);

      setIsRecording(true);
      setRecordSeconds(0);
      recordStartRef.current = Date.now();
      setLogs([]);
      appendLog('LIVE MICROPHONE CAPTURE ENGAGED...', 'red');
      appendLog('SPEAK CLEARLY INTO MIC (AUTO-STOPS AT 15s)', 'cyan');

      recordTimerRef.current = window.setInterval(() => {
        const elapsed = (Date.now() - recordStartRef.current) / 1000;
        setRecordSeconds(elapsed >= 15 ? 15 : elapsed);
      }, 100);
    } catch {
      setError('Microphone access was denied. Allow microphone permission or upload a .wav / .mp3 file.');
    }
  };

  useEffect(() => {
    if (isRecording && recordSeconds >= 15) {
      stopRecording();
    }
  }, [isRecording, recordSeconds, stopRecording]);

  const togglePlayback = () => {
    const el = audioElRef.current;
    if (!el || !loadedAudio) return;
    if (isPlaying) {
      el.pause();
      setIsPlaying(false);
    } else {
      el.play().then(() => setIsPlaying(true)).catch(() => undefined);
    }
  };

  const handleSeek = (pct: number) => {
    const el = audioElRef.current;
    if (!el || !loadedAudio || !Number.isFinite(el.duration) || el.duration <= 0) return;
    el.currentTime = pct * el.duration;
    setPlaybackProgress(pct);
  };

  const handleReset = () => {
    if (isRecording) stopRecording();
    stopPlayback();
    setLoadedAudio((prev) => {
      if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
      return null;
    });
    setResult(null);
    setError(null);
    setLogs(INITIAL_LOGS);
  };

  return (
    <div className="min-h-screen bg-[#0B1120] studio-grid-bg text-[#F1F5F9] flex flex-col">
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a"
        className="hidden"
        onChange={handleFileChange}
      />

      {loadedAudio && (
        <audio
          ref={audioElRef}
          src={loadedAudio.objectUrl}
          onTimeUpdate={(e) => {
            const el = e.currentTarget;
            if (el.duration > 0) setPlaybackProgress(el.currentTime / el.duration);
          }}
          onEnded={() => {
            setIsPlaying(false);
            setPlaybackProgress(0);
          }}
        />
      )}

      <header className="border-b border-[#1E2B45] bg-[#0B1120]/95 backdrop-blur sticky top-0 z-20">
        <div className="max-w-[1380px] mx-auto px-5 h-16 flex items-center justify-between gap-6">
          <a
            href="#top"
            className="font-display text-sm sm:text-base font-bold tracking-wider text-[#F1F5F9] whitespace-nowrap shrink-0"
          >
            CHRONOS-SONIC // VOCAL TELEMETRY UNIT
          </a>

          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={isRecording || isAnalyzing}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#6366F1] hover:bg-[#4F46E5] disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Load Tape</span>
          </button>
        </div>
      </header>

      <main id="top" className="flex-1 max-w-[1380px] w-full mx-auto px-5 py-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className="space-y-5"
          >
            <section
              className={`rounded-md border px-4 py-3.5 transition-colors flex flex-wrap items-center justify-between gap-4 ${
                isDragging
                  ? 'border-[#38BDF8] bg-[#10233A]'
                  : 'border-[#24324D] bg-[#111A2E]'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isRecording || isAnalyzing}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-[#6366F1] hover:bg-[#4F46E5] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <Upload className="w-4 h-4" />
                  <span>Load Tape (Upload Audio)</span>
                </button>

                {!isRecording ? (
                  <button
                    onClick={startRecording}
                    disabled={isAnalyzing}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md border border-[#38BDF8]/45 bg-[#0E1E30] hover:bg-[#132942] disabled:opacity-50 text-[#38BDF8] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
                  >
                    <Mic className="w-4 h-4" />
                    <span>Record Live</span>
                  </button>
                ) : (
                  <button
                    onClick={stopRecording}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md border border-[#F43F5E] bg-[#36111F] hover:bg-[#481729] text-[#FB7185] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap tabular-nums"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>Stop ({recordSeconds.toFixed(1)}s)</span>
                  </button>
                )}

                {loadedAudio && !isRecording && (
                  <>
                    <button
                      onClick={togglePlayback}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-md border border-[#2E3F5E] bg-[#162036] hover:bg-[#1F2D4A] text-xs sm:text-sm font-medium text-[#F1F5F9] transition-colors whitespace-nowrap"
                    >
                      {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                      <span>{isPlaying ? 'Pause' : 'Play'}</span>
                    </button>

                    <button
                      onClick={() => void runPipeline(loadedAudio)}
                      disabled={isAnalyzing}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-md border border-[#065F46] bg-[#064E3B]/35 hover:bg-[#065F46]/45 disabled:opacity-50 text-xs sm:text-sm font-medium text-[#34D399] transition-colors whitespace-nowrap"
                    >
                      <Activity className="w-4 h-4" />
                      <span>Re-Analyze</span>
                    </button>

                    <button
                      onClick={handleReset}
                      className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-md text-xs sm:text-sm text-[#94A3B8] hover:text-[#F1F5F9] transition-colors whitespace-nowrap"
                      title="Reset analyzer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Reset</span>
                    </button>
                  </>
                )}
              </div>

              <div className="text-xs font-mono text-[#94A3B8] tabular-nums truncate max-w-full">
                {isDragging ? (
                  <span className="text-[#38BDF8] font-semibold">Drop .wav or .mp3 audio file to load</span>
                ) : loadedAudio ? (
                  <span>
                    {loadedAudio.fileName} · {formatDuration(loadedAudio.features.durationSec)} ·{' '}
                    {(loadedAudio.sizeBytes / 1024).toFixed(0)} KB
                  </span>
                ) : (
                  <span>Accepts .wav, .mp3, .ogg, .flac, .m4a (max 8 MB)</span>
                )}
              </div>

              <div className="w-full pt-3 border-t border-[#1E2B45] flex flex-wrap items-center gap-2 text-xs">
                <span className="text-[#94A3B8] font-mono mr-1">Test Real Sample Voices:</span>
                <button
                  onClick={() => void handleLoadSample('female')}
                  disabled={isRecording || isAnalyzing || loadingPreset !== null}
                  className="px-3 py-1.5 rounded border border-[#9F1239]/70 bg-[#2A101A] hover:bg-[#3A1624] disabled:opacity-50 text-[#FDA4AF] font-mono transition-colors whitespace-nowrap"
                >
                  {loadingPreset === 'female' ? 'Loading...' : 'Female Voice'}
                </button>
                <button
                  onClick={() => void handleLoadSample('male_young')}
                  disabled={isRecording || isAnalyzing || loadingPreset !== null}
                  className="px-3 py-1.5 rounded border border-[#0284C7]/60 bg-[#0F2236] hover:bg-[#152E4A] disabled:opacity-50 text-[#7DD3FC] font-mono transition-colors whitespace-nowrap"
                >
                  {loadingPreset === 'male_young' ? 'Loading...' : 'Male (≤ 60)'}
                </button>
                <button
                  onClick={() => void handleLoadSample('male_senior')}
                  disabled={isRecording || isAnalyzing || loadingPreset !== null}
                  className="px-3 py-1.5 rounded border border-[#B45309]/70 bg-[#231C0F] hover:bg-[#322714] disabled:opacity-50 text-[#FCD34D] font-mono transition-colors whitespace-nowrap"
                >
                  {loadingPreset === 'male_senior' ? 'Loading...' : 'Senior Male (> 60)'}
                </button>
              </div>
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] gap-5 items-start">
              <div className="space-y-4 order-2 lg:order-1">
                <OscilloscopeCanvas
                  audio={loadedAudio}
                  isRecording={isRecording}
                  liveSamples={liveSamples}
                  isAnalyzing={isAnalyzing}
                  playbackProgress={playbackProgress}
                  onSeek={handleSeek}
                />

                <div className="rounded-md border border-[#24324D] bg-[#111A2E] px-4 py-3.5">
                  <div className="text-[11px] font-mono text-[#94A3B8] font-medium mb-2.5 tracking-wider">
                    EXTRACTED ACOUSTIC TELEMETRY (WEB AUDIO DSP)
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-4 font-mono">
                    <div>
                      <div className="text-[10px] text-[#64748B]">MEDIAN F0</div>
                      <div className="text-sm font-semibold text-[#38BDF8] tabular-nums">
                        {loadedAudio && loadedAudio.features.f0MedianHz > 0
                          ? `${loadedAudio.features.f0MedianHz.toFixed(1)} Hz`
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#64748B]">PITCH σ</div>
                      <div className="text-sm font-semibold text-[#F1F5F9] tabular-nums">
                        {loadedAudio && loadedAudio.features.f0StdHz > 0
                          ? `${loadedAudio.features.f0StdHz.toFixed(1)} Hz`
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#64748B]">CENTROID</div>
                      <div className="text-sm font-semibold text-[#818CF8] tabular-nums">
                        {loadedAudio ? `${loadedAudio.features.spectralCentroidHz} Hz` : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#64748B]">ROLLOFF</div>
                      <div className="text-sm font-semibold text-[#F1F5F9] tabular-nums">
                        {loadedAudio ? `${loadedAudio.features.spectralRolloffHz} Hz` : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#64748B]">RMS ENERGY</div>
                      <div className="text-sm font-semibold text-[#34D399] tabular-nums">
                        {loadedAudio ? loadedAudio.features.rmsMean.toFixed(3) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#64748B]">ZCR RATE</div>
                      <div className="text-sm font-semibold text-[#F1F5F9] tabular-nums">
                        {loadedAudio ? loadedAudio.features.zcrMean.toFixed(3) : '—'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-4 order-1 lg:order-2">
                <ResultPanel
                  result={result}
                  isAnalyzing={isAnalyzing}
                  error={error}
                  onReset={handleReset}
                />

                <CrtMonitor
                  logs={logs}
                  isAnalyzing={isAnalyzing}
                  resultStatus={result?.status ?? null}
                />
              </div>
            </div>
          </div>
      </main>

      <footer className="border-t border-[#1E2B45] bg-[#0B1120]">
        <div className="max-w-[1380px] mx-auto px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#64748B]">
          <span>Chronos-Sonic Voice Analyzer · Detects Male &amp; Female → Female rejected · Male ≤ 60 age only · Male &gt; 60 Senior Citizen + emotion</span>
          <span className="font-mono text-[#94A3B8]">Live Audio Analyzer</span>
        </div>
      </footer>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { AlertTriangle, Award, Clock, RotateCcw, ShieldAlert, Volume2 } from 'lucide-react';
import type { AnalysisResponse } from '../types/telemetry';
import { EmotionRadar } from './EmotionRadar';

interface ResultPanelProps {
  result: AnalysisResponse | null;
  isAnalyzing: boolean;
  error: string | null;
  onReset: () => void;
}

export function ResultPanel({ result, isAnalyzing, error, onReset }: ResultPanelProps) {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!isAnalyzing) {
      setElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec((Date.now() - start) / 1000);
    }, 100);
    return () => window.clearInterval(timer);
  }, [isAnalyzing]);

  if (error) {
    return (
      <div
        role="alert"
        className="rounded-md border border-[#9F1239] bg-[#230E18] p-6 space-y-3"
      >
        <div className="flex items-center gap-2 text-[#FB7185] font-mono text-sm font-semibold">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>ANALYSIS ERROR</span>
        </div>
        <p className="text-sm text-[#FECDD3] leading-relaxed">{error}</p>
        <button
          onClick={onReset}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#9F1239] bg-[#361524] text-xs font-mono text-[#FDA4AF] hover:bg-[#4A1C32] transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset Console</span>
        </button>
      </div>
    );
  }

  if (isAnalyzing) {
    return (
      <div className="rounded-md border border-[#3730A3] bg-[#131933] p-7 flex flex-col items-center justify-center text-center gap-3 min-h-[240px]">
        <div className="relative h-1.5 w-48 overflow-hidden rounded-sm bg-[#1E294D]">
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-[#818CF8] to-transparent animate-scope-sweep" />
        </div>
        <div className="font-mono text-sm font-semibold text-[#A5B4FC] tracking-wider">
          SCANNING FREQUENCY &amp; VOCAL TIMBRE...
        </div>
        <p className="text-xs text-[#94A3B8] max-w-xs leading-relaxed">
          Stage 1 Gender Gatekeeper is inspecting pitch and vocal resonance.
        </p>
        <div className="font-mono text-xs text-[#818CF8] tabular-nums">
          Elapsed: {elapsedSec.toFixed(1)}s
        </div>
      </div>
    );
  }

  if (!result) {
    return (
      <div className="rounded-md border border-[#24324D] bg-[#111A2E] p-7 flex flex-col items-center justify-center text-center gap-2.5 min-h-[240px]">
        <Volume2 className="w-6 h-6 text-[#64748B]" />
        <div className="font-display text-base font-semibold text-[#E2E8F0] tracking-wide">
          Male &amp; Female Voice Classifier
        </div>
        <p className="text-xs text-[#94A3B8] max-w-sm leading-relaxed">
          Upload a .wav/.mp3 voice note, record live, or try a sample voice below. Female voices halt with &ldquo;Upload male voice.&rdquo; Male voices ≤ 60 show age only; Male voices &gt; 60 unlock Senior Citizen emotion recognition.
        </p>
      </div>
    );
  }

  if (result.status === 'no_speech') {
    return (
      <div className="rounded-md border border-[#92400E] bg-[#1F1A10] p-6 space-y-2.5">
        <div className="flex items-center gap-2 text-[#FBBF24] font-mono text-sm font-semibold">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>SIGNAL UNCLEAR</span>
        </div>
        <p className="text-sm text-[#FDE68A]">{result.message}</p>
        {result.acousticNotes && (
          <p className="text-xs text-[#CBD5E1]">{result.acousticNotes}</p>
        )}
      </div>
    );
  }

  if (result.status === 'rejected_female') {
    return (
      <div
        role="alert"
        className="rounded-md border-2 border-[#F43F5E] bg-[#240D16] p-7 text-center space-y-4 animate-alert-flash"
      >
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-full border border-[#F43F5E]/60 bg-[#3B1322] text-[#FB7185] mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <div className="font-mono text-xs text-[#FDA4AF] font-semibold tracking-wider">
            GENDER DETECTED: FEMALE · PIPELINE HALTED
          </div>
          <div className="font-display text-3xl font-bold text-[#FB7185] tracking-wide">
            Upload male voice.
          </div>
        </div>
        <div className="text-xs font-mono text-[#FECDD3] tabular-nums">
          Detected: Female · Confidence {result.genderConfidence.toFixed(1)}% · Stages 2 &amp; 3 aborted
        </div>
      </div>
    );
  }

  if (result.status === 'male_standard') {
    return (
      <div className="rounded-md border-2 border-[#38BDF8] bg-[#0F1E30] p-7 space-y-5">
        <div className="flex items-center justify-between gap-2 text-xs font-mono">
          <span className="text-[#34D399] font-semibold">GENDER VERIFIED: MALE</span>
          <span className="text-[#94A3B8] tabular-nums">CONF {result.genderConfidence.toFixed(1)}%</span>
        </div>

        <div className="border-y border-[#1E3A54] py-5 text-center space-y-1">
          <div className="font-mono text-[11px] text-[#7DD3FC] font-medium tracking-widest">
            STAGE 2 · AGE ESTIMATION
          </div>
          <div className="font-display text-4xl font-bold text-[#F1F5F9] tabular-nums">
            Detected Age: {result.ageYears} years
          </div>
        </div>

        <div className="flex items-center justify-center gap-2 text-xs font-mono text-[#94A3B8]">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>Age ≤ 60 · Emotion recognition bypassed per protocol</span>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-md border-2 border-[#FBBF24] bg-[#1E1A12] p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#3D331B] pb-3">
        <div className="inline-flex items-center gap-2 text-[#FBBF24] font-mono text-xs font-bold tracking-wider">
          <Award className="w-4 h-4 shrink-0" />
          <span>SENIOR CITIZEN STATUS CONFIRMED</span>
        </div>
        <span className="text-[11px] font-mono text-[#34D399] font-semibold tabular-nums">
          MALE · {result.genderConfidence.toFixed(1)}%
        </span>
      </div>

      <div className="grid grid-cols-2 gap-4 pb-2 border-b border-[#3D331B]">
        <div>
          <div className="text-[11px] font-mono text-[#D6C28F]">DETECTED AGE</div>
          <div className="font-display text-3xl font-bold text-[#FBBF24] tabular-nums">
            {result.ageYears} <span className="text-sm font-mono font-normal text-[#E5D3A8]">years</span>
          </div>
        </div>
        <div>
          <div className="text-[11px] font-mono text-[#D6C28F]">DOMINANT EMOTION</div>
          <div className="font-display text-3xl font-bold text-[#F1F5F9]">
            {result.emotion}
          </div>
        </div>
      </div>

      {result.emotion && result.emotionScores && (
        <EmotionRadar dominant={result.emotion} scores={result.emotionScores} />
      )}

      {result.acousticNotes && (
        <p className="text-xs text-[#DED1B1] border-t border-[#3D331B] pt-3 leading-relaxed">
          {result.acousticNotes}
        </p>
      )}
    </div>
  );
}

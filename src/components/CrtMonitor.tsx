import { useEffect, useRef } from 'react';
import type { CrtLogEntry, PipelineStatus } from '../types/telemetry';

interface CrtMonitorProps {
  logs: CrtLogEntry[];
  isAnalyzing: boolean;
  resultStatus: PipelineStatus | null;
}

const TONE_CLASS: Record<CrtLogEntry['tone'], string> = {
  green: 'text-[#34D399]',
  amber: 'text-[#FBBF24]',
  cyan: 'text-[#38BDF8]',
  red: 'text-[#FB7185]',
  gold: 'text-[#FDE047] font-medium',
  dim: 'text-[#64748B]',
};

export function CrtMonitor({ logs, isAnalyzing, resultStatus }: CrtMonitorProps) {
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [logs.length]);

  const stage1State = isAnalyzing
    ? 'active'
    : resultStatus === 'rejected_female'
      ? 'halted'
      : resultStatus === 'male_standard' || resultStatus === 'male_senior'
        ? 'done'
        : 'idle';

  const stage2State =
    resultStatus === 'male_standard' || resultStatus === 'male_senior'
      ? 'done'
      : resultStatus === 'rejected_female'
        ? 'skipped'
        : 'idle';

  const stage3State =
    resultStatus === 'male_senior'
      ? 'done'
      : resultStatus === 'male_standard' || resultStatus === 'rejected_female'
        ? 'skipped'
        : 'idle';

  const stateStyle = (state: string) => {
    if (state === 'done') return 'text-[#34D399] border-[#065F46] bg-[#064E3B]/25';
    if (state === 'halted') return 'text-[#FB7185] border-[#9F1239] bg-[#881337]/25';
    if (state === 'active') return 'text-[#A5B4FC] border-[#4338CA] bg-[#312E81]/35';
    if (state === 'skipped') return 'text-[#64748B] border-[#1E293B] bg-[#0F172A]';
    return 'text-[#94A3B8] border-[#24324D] bg-[#0D1526]';
  };

  const stateText = (state: string, doneLabel: string) => {
    if (state === 'done') return doneLabel;
    if (state === 'halted') return 'HALTED';
    if (state === 'active') return 'SCANNING';
    if (state === 'skipped') return 'BYPASSED';
    return 'STANDBY';
  };

  return (
    <div className="rounded-md border border-[#24324D] bg-[#111A2E] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#1E2B45] bg-[#0E1626] text-xs font-mono">
        <span className="text-[#34D399] font-semibold tracking-wider">DIAGNOSTIC CRT MONITOR</span>
        <span className={`tabular-nums font-medium ${isAnalyzing ? 'text-[#818CF8]' : 'text-[#64748B]'}`}>
          {isAnalyzing ? 'PROCESSING...' : 'READY'}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 px-4 pt-3 pb-3 border-b border-[#1E2B45] font-mono text-[11px]">
        <div className={`px-2.5 py-2 rounded border ${stateStyle(stage1State)}`}>
          <div className="text-[10px] opacity-80">STAGE 1 · MALE / FEMALE</div>
          <div className="font-semibold truncate">
            {stage1State === 'halted' ? 'FEMALE · HALT' : stateText(stage1State, 'MALE OK')}
          </div>
        </div>
        <div className={`px-2.5 py-2 rounded border ${stateStyle(stage2State)}`}>
          <div className="text-[10px] opacity-80">STAGE 2 · AGE</div>
          <div className="font-semibold truncate">{stateText(stage2State, 'ESTIMATED')}</div>
        </div>
        <div className={`px-2.5 py-2 rounded border ${stateStyle(stage3State)}`}>
          <div className="text-[10px] opacity-80">STAGE 3 · EMOTION</div>
          <div className="font-semibold truncate">{stateText(stage3State, 'UNLOCKED')}</div>
        </div>
      </div>

      <div className="relative h-44 overflow-y-auto px-4 py-3 font-mono text-xs leading-relaxed bg-[#080D18] crt-scanlines">
        {logs.map((entry) => (
          <div key={entry.id} className="flex gap-2.5">
            <span className="text-[#475569] tabular-nums shrink-0">{entry.timestamp}</span>
            <span className={TONE_CLASS[entry.tone]}>&gt; {entry.text}</span>
          </div>
        ))}
        {isAnalyzing && (
          <div className="text-[#818CF8] mt-1 font-medium">&gt; _</div>
        )}
        <div ref={endRef} />
      </div>
    </div>
  );
}

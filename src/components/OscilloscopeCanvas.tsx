import { useEffect, useRef, useState } from 'react';
import type { LoadedAudio } from '../types/telemetry';
import { formatDuration } from '../utils/audioDsp';

interface OscilloscopeCanvasProps {
  audio: LoadedAudio | null;
  isRecording: boolean;
  liveSamples: number[];
  isAnalyzing: boolean;
  playbackProgress: number; // 0..1
  onSeek?: (progress: number) => void;
}

/**
 * Midnight Slate scientific spectrogram ramp: navy -> indigo -> sky -> violet -> emerald.
 */
function heatColor(value: number): string {
  const v = Math.max(0, Math.min(1, value));
  if (v < 0.25) {
    const t = v / 0.25;
    return `rgb(${Math.round(8 + t * 22)}, ${Math.round(13 + t * 27)}, ${Math.round(24 + t * 76)})`;
  }
  if (v < 0.55) {
    const t = (v - 0.25) / 0.3;
    return `rgb(${Math.round(30 + t * 69)}, ${Math.round(40 + t * 62)}, ${Math.round(100 + t * 141)})`;
  }
  if (v < 0.8) {
    const t = (v - 0.55) / 0.25;
    return `rgb(${Math.round(99 - t * 43)}, ${Math.round(102 + t * 87)}, ${Math.round(241 + t * 7)})`;
  }
  const t = (v - 0.8) / 0.2;
  return `rgb(${Math.round(56 - t * 4)}, ${Math.round(189 + t * 22)}, ${Math.round(248 - t * 95)})`;
}

export function OscilloscopeCanvas({
  audio,
  isRecording,
  liveSamples,
  isAnalyzing,
  playbackProgress,
  onSeek,
}: OscilloscopeCanvasProps) {
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const specCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{ xPct: number; timeStr: string; freqHz?: number } | null>(null);
  const [scanPhase, setScanPhase] = useState(0);

  useEffect(() => {
    if (!isAnalyzing) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      setScanPhase(((now - start) % 1200) / 1200);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isAnalyzing]);

  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(dpr, dpr);

      const w = rect.width;
      const h = rect.height;
      const midY = h / 2;

      ctx.fillStyle = '#080D18';
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 10; i++) {
        const x = (w / 10) * i;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let j = 1; j < 4; j++) {
        const y = (h / 4) * j;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(99, 102, 241, 0.32)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(w, midY);
      ctx.stroke();
      ctx.setLineDash([]);

      if (isRecording && liveSamples.length > 1) {
        ctx.save();
        ctx.strokeStyle = '#FB7185';
        ctx.lineWidth = 2;
        ctx.shadowColor = 'rgba(244, 63, 94, 0.55)';
        ctx.shadowBlur = 8;
        ctx.beginPath();
        for (let i = 0; i < liveSamples.length; i++) {
          const x = (i / (liveSamples.length - 1)) * w;
          const y = midY - liveSamples[i] * (h * 0.42);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      } else if (audio && audio.waveformPeaks.length > 0) {
        const peaks = audio.waveformPeaks;
        const barStep = w / peaks.length;

        ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.beginPath();
        ctx.moveTo(0, midY);
        for (let i = 0; i < peaks.length; i++) {
          const x = i * barStep + barStep * 0.5;
          ctx.lineTo(x, midY - peaks[i] * (h * 0.41));
        }
        for (let i = peaks.length - 1; i >= 0; i--) {
          const x = i * barStep + barStep * 0.5;
          ctx.lineTo(x, midY + peaks[i] * (h * 0.41));
        }
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = Math.max(1.25, barStep * 0.48);
        ctx.beginPath();
        for (let i = 0; i < peaks.length; i++) {
          const x = i * barStep + barStep * 0.5;
          const amp = Math.max(1.5, peaks[i] * (h * 0.41));
          ctx.moveTo(x, midY - amp);
          ctx.lineTo(x, midY + amp);
        }
        ctx.stroke();

        if (playbackProgress > 0 && playbackProgress <= 1) {
          const px = playbackProgress * w;
          ctx.strokeStyle = '#FBBF24';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(px, 0);
          ctx.lineTo(px, h);
          ctx.stroke();
        }
      } else {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, midY);
        ctx.lineTo(w, midY);
        ctx.stroke();

        ctx.fillStyle = '#64748B';
        ctx.font = '12px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('STANDBY — LOAD AUDIO TAPE OR RECORD LIVE', w / 2, midY - 14);
      }

      if (isAnalyzing) {
        const sx = scanPhase * w;
        const grad = ctx.createLinearGradient(sx - 64, 0, sx + 4, 0);
        grad.addColorStop(0, 'rgba(99, 102, 241, 0)');
        grad.addColorStop(1, 'rgba(99, 102, 241, 0.32)');
        ctx.fillStyle = grad;
        ctx.fillRect(Math.max(0, sx - 64), 0, 68, h);
        ctx.strokeStyle = '#818CF8';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, h);
        ctx.stroke();
      }

      if (hoverInfo && audio) {
        const hx = hoverInfo.xPct * w;
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, 0);
        ctx.lineTo(hx, h);
        ctx.stroke();
      }
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [audio, isRecording, liveSamples, isAnalyzing, scanPhase, playbackProgress, hoverInfo]);

  useEffect(() => {
    const canvas = specCanvasRef.current;
    if (!canvas) return;
    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(dpr, dpr);

      const w = rect.width;
      const h = rect.height;

      ctx.fillStyle = '#080D18';
      ctx.fillRect(0, 0, w, h);

      if (audio && audio.spectrogramFrames.length > 0) {
        const frames = audio.spectrogramFrames;
        const cols = frames.length;
        const bands = frames[0].length;
        const cellW = w / cols;
        const cellH = h / bands;

        for (let c = 0; c < cols; c++) {
          const col = frames[c];
          for (let b = 0; b < bands; b++) {
            const val = col[b];
            if (val < 0.03) continue;
            ctx.fillStyle = heatColor(val);
            ctx.fillRect(c * cellW, h - (b + 1) * cellH, Math.ceil(cellW), Math.ceil(cellH));
          }
        }

        if (playbackProgress > 0 && playbackProgress <= 1) {
          const px = playbackProgress * w;
          ctx.strokeStyle = '#FBBF24';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(px, 0);
          ctx.lineTo(px, h);
          ctx.stroke();
        }
      } else {
        ctx.strokeStyle = 'rgba(99, 102, 241, 0.1)';
        for (let j = 1; j < 4; j++) {
          const y = (h / 4) * j;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }
        ctx.fillStyle = '#64748B';
        ctx.font = '11px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('FFT SPECTROGRAM (0 – 6.5 kHz)', w / 2, h / 2 + 4);
      }

      if (hoverInfo && audio) {
        const hx = hoverInfo.xPct * w;
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, 0);
        ctx.lineTo(hx, h);
        ctx.stroke();
      }
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [audio, playbackProgress, hoverInfo]);

  const handleMove = (e: React.MouseEvent<HTMLCanvasElement>, includeFreq: boolean) => {
    if (!audio) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const yPct = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    const maxHz = Math.min(6500, audio.features.sampleRate / 2);
    setHoverInfo({
      xPct,
      timeStr: formatDuration(xPct * audio.features.durationSec),
      freqHz: includeFreq ? Math.round(yPct * maxHz) : undefined,
    });
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!audio || !onSeek) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(xPct);
  };

  return (
    <div className="flex flex-col gap-3.5">
      <div className="rounded-md border border-[#24324D] bg-[#111A2E] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#1E2B45] bg-[#0E1626] text-xs font-mono">
          <span className="text-[#38BDF8] font-semibold tracking-wider">CH-1 OSCILLOSCOPE WAVEFORM</span>
          <span className="text-[#94A3B8] tabular-nums">
            {hoverInfo
              ? `T ${hoverInfo.timeStr}`
              : isRecording
                ? 'LIVE MIC INPUT'
                : audio
                  ? `${formatDuration(audio.features.durationSec)} · ${(audio.features.sampleRate / 1000).toFixed(1)} kHz`
                  : 'IDLE'}
          </span>
        </div>
        <div className="relative h-44 w-full crt-scanlines">
          <canvas
            ref={waveCanvasRef}
            onMouseMove={(e) => handleMove(e, false)}
            onMouseLeave={() => setHoverInfo(null)}
            onClick={handleClick}
            className="block h-full w-full cursor-crosshair"
            aria-label="Audio waveform oscilloscope"
          />
        </div>
      </div>

      <div className="rounded-md border border-[#24324D] bg-[#111A2E] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#1E2B45] bg-[#0E1626] text-xs font-mono">
          <span className="text-[#818CF8] font-semibold tracking-wider">CH-2 FFT SPECTROGRAM</span>
          <span className="text-[#94A3B8] tabular-nums">
            {hoverInfo && hoverInfo.freqHz !== undefined
              ? `${hoverInfo.timeStr} · ${hoverInfo.freqHz} Hz`
              : audio
                ? `F0 ${audio.features.f0MedianHz > 0 ? `${audio.features.f0MedianHz.toFixed(1)} Hz` : 'N/A'} · CENTROID ${audio.features.spectralCentroidHz} Hz`
                : '0 Hz – 6.5 kHz'}
          </span>
        </div>
        <div className="relative h-36 w-full">
          <canvas
            ref={specCanvasRef}
            onMouseMove={(e) => handleMove(e, true)}
            onMouseLeave={() => setHoverInfo(null)}
            onClick={handleClick}
            className="block h-full w-full cursor-crosshair"
            aria-label="Audio FFT spectrogram"
          />
          <div className="pointer-events-none absolute left-2 top-1.5 text-[10px] font-mono text-[#CBD5E1]/75">
            6.5 kHz
          </div>
          <div className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] font-mono text-[#CBD5E1]/75">
            3.2 kHz
          </div>
          <div className="pointer-events-none absolute left-2 bottom-1 text-[10px] font-mono text-[#CBD5E1]/75">
            0 Hz
          </div>
        </div>
        <div className="flex items-center justify-between px-4 py-2 border-t border-[#1E2B45] bg-[#0E1626] text-[10px] font-mono text-[#94A3B8]">
          <span>Spectral Energy Ramp</span>
          <div className="flex items-center gap-2">
            <span>Low</span>
            <div
              className="h-2 w-28 rounded-sm border border-[#24324D]"
              style={{
                background: 'linear-gradient(90deg, #080D18 0%, #1E2864 28%, #6366F1 55%, #38BDF8 80%, #34D399 100%)',
              }}
            />
            <span>Peak</span>
          </div>
        </div>
      </div>
    </div>
  );
}

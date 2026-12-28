import type { AcousticFeatures, LoadedAudio } from '../types/telemetry';

/**
 * Downmix an AudioBuffer to a normalized mono Float32Array.
 */
function toMono(buffer: AudioBuffer): Float32Array {
  const { length, numberOfChannels } = buffer;
  const mono = new Float32Array(length);
  for (let ch = 0; ch < numberOfChannels; ch++) {
    const channelData = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      mono[i] += channelData[i] / numberOfChannels;
    }
  }
  return mono;
}

/**
 * Lightweight Cooley-Tukey radix-2 FFT magnitude spectrum (real signal).
 */
function computeFftMagnitudes(frame: Float32Array): Float32Array {
  const n = frame.length;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);

  // Hann window
  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    real[i] = frame[i] * w;
  }

  // Bit-reversal permutation
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
  }

  // Butterfly stages
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenReal = Math.cos(ang);
    const wlenImag = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wr = 1;
      let wi = 0;
      const half = len >> 1;
      for (let k = 0; k < half; k++) {
        const uR = real[i + k];
        const uI = imag[i + k];
        const vR = real[i + k + half] * wr - imag[i + k + half] * wi;
        const vI = real[i + k + half] * wi + imag[i + k + half] * wr;
        real[i + k] = uR + vR;
        imag[i + k] = uI + vI;
        real[i + k + half] = uR - vR;
        imag[i + k + half] = uI - vI;
        const nextWr = wr * wlenReal - wi * wlenImag;
        wi = wr * wlenImag + wi * wlenReal;
        wr = nextWr;
      }
    }
  }

  const bins = n >> 1;
  const mags = new Float32Array(bins);
  for (let i = 0; i < bins; i++) {
    mags[i] = Math.hypot(real[i], imag[i]);
  }
  return mags;
}

/**
 * Autocorrelation pitch estimation across voiced frames (65 Hz – 420 Hz).
 */
function estimatePitchStats(mono: Float32Array, sr: number): { median: number; std: number } {
  const frameSize = 2048;
  const hop = Math.max(512, Math.floor(mono.length / 48));
  const minLag = Math.floor(sr / 420);
  const maxLag = Math.min(Math.floor(sr / 65), Math.floor(frameSize / 2));
  const f0Values: number[] = [];

  for (let start = 0; start + frameSize <= mono.length; start += hop) {
    let energy = 0;
    for (let i = 0; i < frameSize; i++) {
      const s = mono[start + i];
      energy += s * s;
    }
    const rms = Math.sqrt(energy / frameSize);
    if (rms < 0.015) continue;

    let bestLag = -1;
    let bestCorr = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let sum = 0;
      let normA = 0;
      let normB = 0;
      for (let i = 0; i < frameSize - lag; i += 2) {
        const a = mono[start + i];
        const b = mono[start + i + lag];
        sum += a * b;
        normA += a * a;
        normB += b * b;
      }
      const denom = Math.sqrt(normA * normB);
      const corr = denom > 1e-8 ? sum / denom : 0;
      if (corr > bestCorr) {
        bestCorr = corr;
        bestLag = lag;
      }
    }

    if (bestLag > 0 && bestCorr > 0.45) {
      f0Values.push(sr / bestLag);
    }
  }

  if (f0Values.length === 0) return { median: 0, std: 0 };
  f0Values.sort((a, b) => a - b);
  const median = f0Values[Math.floor(f0Values.length / 2)];
  const mean = f0Values.reduce((acc, v) => acc + v, 0) / f0Values.length;
  const variance = f0Values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / f0Values.length;
  return { median, std: Math.sqrt(variance) };
}

/**
 * Compute real waveform peaks, spectrogram frames, and acoustic DSP metrics from an AudioBuffer.
 */
export function extractTelemetry(audioBuffer: AudioBuffer): {
  features: AcousticFeatures;
  waveformPeaks: number[];
  spectrogramFrames: number[][];
} {
  const mono = toMono(audioBuffer);
  const sr = audioBuffer.sampleRate;
  const n = mono.length;

  // Waveform peaks (240 buckets for crisp oscilloscope display)
  const peakBuckets = 240;
  const blockSize = Math.max(1, Math.floor(n / peakBuckets));
  const waveformPeaks: number[] = [];
  let maxPeak = 0;
  let rmsSum = 0;
  let zcrCount = 0;

  for (let i = 0; i < n; i++) {
    const s = mono[i];
    const abs = Math.abs(s);
    if (abs > maxPeak) maxPeak = abs;
    rmsSum += s * s;
    if (i > 0 && ((s >= 0 && mono[i - 1] < 0) || (s < 0 && mono[i - 1] >= 0))) {
      zcrCount++;
    }
  }

  for (let b = 0; b < peakBuckets; b++) {
    const start = b * blockSize;
    const end = Math.min(n, start + blockSize);
    let peak = 0;
    for (let i = start; i < end; i++) {
      const v = Math.abs(mono[i]);
      if (v > peak) peak = v;
    }
    waveformPeaks.push(maxPeak > 1e-6 ? peak / maxPeak : 0);
  }

  // Spectrogram frames (96 columns x 48 frequency bands up to ~6.5 kHz)
  const fftSize = 512;
  const specCols = 96;
  const specBands = 48;
  const maxUsefulHz = Math.min(6500, sr / 2);
  const maxUsefulBin = Math.min(fftSize / 2, Math.floor((maxUsefulHz / (sr / 2)) * (fftSize / 2)));
  const frameBuf = new Float32Array(fftSize);
  const spectrogramFrames: number[][] = [];

  let centroidWeighted = 0;
  let centroidEnergy = 0;
  let rolloffAccum = 0;
  let frameCount = 0;

  for (let c = 0; c < specCols; c++) {
    const center = Math.floor((c / Math.max(1, specCols - 1)) * Math.max(0, n - fftSize));
    for (let i = 0; i < fftSize; i++) {
      frameBuf[i] = center + i < n ? mono[center + i] : 0;
    }
    const mags = computeFftMagnitudes(frameBuf);

    // Spectral centroid & rolloff (85%)
    let magSum = 0;
    let freqWeighted = 0;
    for (let i = 0; i < mags.length; i++) {
      const hz = (i * sr) / fftSize;
      magSum += mags[i];
      freqWeighted += hz * mags[i];
    }
    if (magSum > 1e-6) {
      centroidWeighted += freqWeighted;
      centroidEnergy += magSum;
      let running = 0;
      const target = magSum * 0.85;
      for (let i = 0; i < mags.length; i++) {
        running += mags[i];
        if (running >= target) {
          rolloffAccum += (i * sr) / fftSize;
          break;
        }
      }
      frameCount++;
    }

    // Group into display bands with log amplitude scaling
    const col: number[] = [];
    for (let b = 0; b < specBands; b++) {
      const bStart = Math.floor((b / specBands) * maxUsefulBin);
      const bEnd = Math.max(bStart + 1, Math.floor(((b + 1) / specBands) * maxUsefulBin));
      let acc = 0;
      for (let k = bStart; k < bEnd; k++) {
        acc += mags[k];
      }
      const avg = acc / (bEnd - bStart);
      const db = Math.min(1, Math.max(0, Math.log10(1 + avg * 2.6) / 1.8));
      col.push(db);
    }
    spectrogramFrames.push(col);
  }

  const pitch = estimatePitchStats(mono, sr);

  const features: AcousticFeatures = {
    durationSec: audioBuffer.duration,
    sampleRate: sr,
    channels: audioBuffer.numberOfChannels,
    f0MedianHz: Math.round(pitch.median * 10) / 10,
    f0StdHz: Math.round(pitch.std * 10) / 10,
    rmsMean: Math.round(Math.sqrt(rmsSum / Math.max(1, n)) * 10000) / 10000,
    zcrMean: Math.round((zcrCount / Math.max(1, n)) * 10000) / 10000,
    spectralCentroidHz: centroidEnergy > 0 ? Math.round(centroidWeighted / centroidEnergy) : 0,
    spectralRolloffHz: frameCount > 0 ? Math.round(rolloffAccum / frameCount) : 0,
    peakAmplitude: Math.round(maxPeak * 1000) / 1000,
  };

  return { features, waveformPeaks, spectrogramFrames };
}

/**
 * Decode an uploaded or recorded audio Blob into LoadedAudio telemetry.
 */
export async function decodeAudioBlob(
  blob: Blob,
  fileName: string,
  mimeType?: string,
): Promise<LoadedAudio> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const { features, waveformPeaks, spectrogramFrames } = extractTelemetry(audioBuffer);
    const objectUrl = URL.createObjectURL(blob);
    return {
      fileName,
      mimeType: mimeType || blob.type || 'audio/wav',
      sizeBytes: blob.size,
      blob,
      objectUrl,
      audioBuffer,
      features,
      waveformPeaks,
      spectrogramFrames,
    };
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

/**
 * Convert a Blob to raw base64 (without data URI prefix).
 */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read audio bytes.'));
    reader.onload = () => {
      const str = String(reader.result || '');
      const comma = str.indexOf(',');
      resolve(comma >= 0 ? str.slice(comma + 1) : str);
    };
    reader.readAsDataURL(blob);
  });
}

/**
 * Encode mono Float32 PCM chunks into a standard 16-bit PCM WAV Blob.
 */
export function encodeWavBlob(chunks: Float32Array[], sampleRate: number): Blob {
  let totalLength = 0;
  for (const c of chunks) totalLength += c.length;
  const buffer = new ArrayBuffer(44 + totalLength * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + totalLength * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, 'data');
  view.setUint32(40, totalLength * 2, true);

  let offset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      const sample = Math.max(-1, Math.min(1, chunk[i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Downsample an AudioBuffer into a compact 16 kHz mono 16-bit WAV Blob (max 10s)
 * so analysis uploads stay tiny and fast without affecting local playback quality.
 */
export function audioBufferToCompactWav(
  audioBuffer: AudioBuffer,
  targetSampleRate = 16000,
  maxDurationSec = 10,
): Blob {
  const mono = toMono(audioBuffer);
  const srcRate = audioBuffer.sampleRate;
  const maxSrcSamples = Math.min(mono.length, Math.floor(srcRate * maxDurationSec));
  const outLength = Math.max(1, Math.floor((maxSrcSamples * targetSampleRate) / srcRate));
  const resampled = new Float32Array(outLength);
  const ratio = maxSrcSamples / outLength;

  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = mono[idx] ?? 0;
    const s1 = mono[Math.min(maxSrcSamples - 1, idx + 1)] ?? s0;
    resampled[i] = s0 + (s1 - s0) * frac;
  }

  return encodeWavBlob([resampled], targetSampleRate);
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '00:00.0';
  const mins = Math.floor(seconds / 60);
  const secs = seconds - mins * 60;
  return `${String(mins).padStart(2, '0')}:${secs.toFixed(1).padStart(4, '0')}`;
}

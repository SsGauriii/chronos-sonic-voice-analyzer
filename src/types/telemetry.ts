export type EmotionLabel = 'Happy' | 'Sad' | 'Angry' | 'Neutral' | 'Calm';

export interface AcousticFeatures {
  durationSec: number;
  sampleRate: number;
  channels: number;
  f0MedianHz: number;
  f0StdHz: number;
  rmsMean: number;
  zcrMean: number;
  spectralCentroidHz: number;
  spectralRolloffHz: number;
  peakAmplitude: number;
}

export interface EmotionScores {
  Happy: number;
  Sad: number;
  Angry: number;
  Neutral: number;
  Calm: number;
}

export type PipelineStatus =
  | 'no_speech'
  | 'rejected_female'
  | 'male_standard'
  | 'male_senior';

export interface AnalysisResponse {
  status: PipelineStatus;
  gender: 'Male' | 'Female' | 'Unknown';
  genderConfidence: number;
  message: string;
  ageYears?: number;
  isSenior?: boolean;
  emotion?: EmotionLabel;
  emotionScores?: EmotionScores;
  acousticNotes?: string;
}

export interface CrtLogEntry {
  id: number;
  timestamp: string;
  text: string;
  tone: 'green' | 'amber' | 'cyan' | 'red' | 'gold' | 'dim';
}

export interface LoadedAudio {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  objectUrl: string;
  audioBuffer: AudioBuffer;
  features: AcousticFeatures;
  waveformPeaks: number[];
  spectrogramFrames: number[][];
}

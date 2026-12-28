# Chronos-Sonic Voice Analyzer

Interactive voice analyzer web app that detects speaker gender, estimates age for male speakers, and performs emotion recognition for senior citizens over age 60 — complete with real-time Web Audio DSP oscilloscope waveforms, an FFT spectrogram, and a diagnostic CRT readout.

## Conditional Logic Pipeline

1. **Stage 1 — Gender Detection (Male / Female)**
   - **Female voice detected:** Immediately halts further processing and displays **"Upload male voice."**
   - **Male voice detected:** Proceeds to Stage 2.
2. **Stage 2 — Age Estimation (Male Only)**
   - **Age ≤ 60:** Displays only **"Detected Age: X years"** (emotion detection bypassed).
   - **Age > 60:** Flags the speaker as **Senior Citizen**, displays age, and unlocks Stage 3.
3. **Stage 3 — Emotion Recognition (Senior Citizens Only)**
   - Classifies vocal emotion (`Happy`, `Sad`, `Angry`, `Neutral`, `Calm`) with a five-axis radar chart and score breakdown.

## Features

- Upload `.wav`, `.mp3`, `.ogg`, `.flac`, or `.m4a` voice notes (max 8 MB) or record live via microphone.
- Compact 16 kHz mono WAV resampling for fast backend analysis while preserving original local playback quality.
- Interactive oscilloscope waveform & FFT spectrogram with hover coordinate readouts and click-to-seek playhead.
- One-click real sample voice buttons (`Female Voice`, `Male (≤ 60)`, `Senior Male (> 60)`) to test every branch immediately.
- Server-side `/api/analyze-audio` endpoint with strict input validation and MIME type allowlisting.

## Local Development

```bash
npm install
cp .env.example .env   # Set GEMINI_API_KEY
npm run dev
```

## Build & Production

```bash
npm run build
npm start
```

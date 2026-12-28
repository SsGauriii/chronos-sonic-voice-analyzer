<div align="center">

# Chronos-Sonic Voice Analyzer

**Interactive voice analyzer web app that detects speaker gender, estimates age for male speakers, and performs emotion recognition for senior citizens over age 60 — complete with real-time Web Audio DSP oscilloscope waveforms, an FFT spectrogram, and a diagnostic CRT readout.**

![Status](https://img.shields.io/badge/Status-Active-00e676?style=for-the-badge)
![Audio](https://img.shields.io/badge/Audio-16kHz%20Mono%20WAV-8a2be2?style=for-the-badge)
![API](https://img.shields.io/badge/Backend-Gemini%20API-ff69b4?style=for-the-badge)
![DSP](https://img.shields.io/badge/Web%20Audio-Oscilloscope%20%26%20FFT-00bfff?style=for-the-badge)

[Features](#-features) • [Pipeline](#-conditional-logic-pipeline) • [Tech Stack](#-tech-stack) • [API](#-api-endpoint) • [Local Development](#-local-development) • [Build](#-build--production)
### 🚀 Live Demo
**[https://chronos-sonic-voice-analyzer.onrender.com](https://chronos-sonic-voice-analyzer.onrender.com)**

</div>

---

## 📋 Overview

**Chronos-Sonic Voice Analyzer** combines browser-based Digital Signal Processing (DSP) with AI-powered vocal analysis. It visualizes uploaded or live-recorded audio on a retro diagnostic CRT interface while enforcing a strict 3-stage conditional evaluation pipeline to protect unnecessary computation and ensure accurate, stage-gated results.

---

## 🔀 Conditional Logic Pipeline

```text
  [ Audio Input: Upload / Mic Record / Sample Button ]
                         │
                         ▼
       [ 16 kHz Mono WAV Resampling (Browser) ]
                         │
                         ▼
      ┌─────────────────────────────────────┐
      │  Stage 1: Gender Detection          │
      └─────────────────────────────────────┘
           │                           │
     (Female Voice)               (Male Voice)
           │                           │
           ▼                           ▼
  Halt & Display:            ┌─────────────────────────────────────┐
  "Upload male voice."       │  Stage 2: Age Estimation (Male)     │
                             └─────────────────────────────────────┘
                                  │                           │
                              (Age ≤ 60)                  (Age > 60)
                                  │                           │
                                  ▼                           ▼
                     Display only:                   Flag as Senior Citizen
                     "Detected Age: X years"         & Unlock Stage 3
                     (Emotion bypassed)                       │
                                                              ▼
                                             ┌─────────────────────────────────────┐
                                             │  Stage 3: Emotion Recognition       │
                                             │  (Happy/Sad/Angry/Neutral/Calm)     │
                                             │  + 5-Axis Radar Chart & Breakdown   │
                                             └─────────────────────────────────────┘

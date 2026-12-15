# REALTIME_VOICE_ARCHITECTURE — Conversational AI Voice Pipeline

> **Objective:** Replace browser-only `Web Speech API` dictation and synthetic CSS bar animations with a low-latency, cross-browser, barge-in-capable conversational interview engine supporting Gemini Live API (primary) and OpenAI Realtime API (optional fallback), while honoring cost limits, privacy disclosures, and graceful degradation.

---

## 1. Current Implementation Audit (15-Field Baseline)

- **Current implementation status:** `PARTIALLY IMPLEMENTED` (dictation in Chromium/Edge), `BROKEN` (cross-browser support + simulated `AudioWaveform`), `MISSING` (real-time conversational voice).
- **Exact source file and line number:** `frontend/src/pages/InterviewRoom.jsx:63-65` (`SpeechRecognition` / `webkitSpeechRecognition`), `152-163` (`window.speechSynthesis`), `frontend/src/components/AudioWaveform.jsx:5, 20, 35` (CSS bar heights driven purely by `isRecording` boolean), `backend/services/quotaService.js:24, 36, 48` (`voiceEnabled` un-enforced on routes), `backend/tests/phase6-voice.test.js`.
- **Frontend route:** `/interviews/:id`.
- **Backend API:** `POST /api/interviews/:id/answers` (receives text `transcript` string + `answerText`; zero audio endpoints or WebSocket server).
- **Database tables:** `interview_answers.transcript` (TEXT), `interviews.mode` (`voice`/`text`/`mixed`).
- **External provider:** Client OS/Browser WebSpeech engine only (zero server audio API).
- **Actual runtime evidence:** `phase6-voice.test.js` (`3/3 passed`: text transcript persisted, pure text works, no raw audio stored server-side). Live microphone stream unverified (Chrome DevTools blocked).
- **Demo or mock dependencies:** `AudioWaveform.jsx:5,20,35` renders deterministic CSS height animations `30 -> 55 -> 80...` unrelated to ambient/voice volume — visually simulates live audio reactivity.
- **Missing functionality:** Cross-browser audio capture (`AudioWorklet` + `MediaStream`), real `AnalyserNode` mic visualization, Gemini Live / OpenAI Realtime bidirectional streaming, Voice Activity Detection (VAD), barge-in interruption, live partial transcripts, reconnect + turn recovery, latency telemetry, per-tier voice minute metering, and Privacy Policy update.

---

## 2. Target Architecture: Dual-Provider Realtime Voice Gateway

```
+-----------------------+        WSS (JSON + Base64/Binary PCM16 16kHz)        +------------------------+
| Browser InterviewRoom | <==================================================> | Node WS Voice Gateway  |
| - AudioWorklet (mic)  |                                                      | - JWT Auth & Ownership |
| - AnalyserNode (wave) |        Fallback: Text + Push-to-Talk WebSpeech      | - Voice Quota Guard    |
| - Jitter Audio Queue  | <--------------------------------------------------> | - Provider Adapter     |
+-----------------------+                                                      +-----------+------------+
                                                                                           |
                                           WSS (BidiGenerateContent / Realtime)            v
                                                                               +------------------------+
                                                                               | Gemini Live API (Pri.) |
                                                                               | OpenAI Realtime (Sec.) |
                                                                               +------------------------+
```

### Why Server-Relayed WebSocket (vs. Direct Browser Ephemeral Token First)?
1. **Prompt & Rubric Confidentiality:** Session rubrics, `expectedConcepts`, `redFlags`, and candidate resume briefs stay inside our Node backend instead of shipping to untrusted client JS.
2. **Exact Usage Metering & Kill-Switch:** Node meters exact bidirectional audio seconds per user (`ai_usage_events` `feature='voice_live'`) and cuts off streams immediately if a Free user has `voiceEnabled = false` or monthly minutes hit zero (`SELECT ... FOR UPDATE`).
3. **Browser Compatibility:** Works identically across Chrome, Firefox, Safari, Edge, and mobile browsers supporting standard `navigator.mediaDevices.getUserMedia` + `AudioContext` (eliminating `webkitSpeechRecognition` browser lock-in).
*(Optimization Trigger: If P95 relay hop latency exceeds budget at `>100` concurrent voice sessions, graduate to WebRTC edge media tokens via LiveKit / OpenAI Realtime WebRTC while keeping grading state on backend.)*

---

## 3. Subsystems Design

### A. Real Audio Capture & Live `AudioWaveform` (`MediaStream` + `AnalyserNode`)
- Replace fake boolean animation in `AudioWaveform.jsx` immediately (even before Live Voice rollout):
  - Connect `navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })` into an `AudioContext`.
  - Feed `AnalyserNode` (`fftSize: 64`) -> `getByteFrequencyData()` -> drive SVG/canvas bar heights (`0.08` floor to `1.0` peak) cleanly at 30fps (honoring `prefers-reduced-motion` with a calm numeric/level meter).
  - Use an `AudioWorkletProcessor` to downsample mic audio cleanly to `PCM16 mono @ 16kHz` in `20ms–40ms` frames (`640–1280` bytes/frame).

### B. Provider Adapter (`backend/services/voiceProvider.js`)
- **Primary (`Gemini Live API` — `gemini-2.5-flash-native-audio` / `BidiGenerateContent`):**
  - Lowest blended token+audio cost inside existing Gemini API relationship.
  - Receives `systemInstruction` containing grounded interviewer persona, current slot objective, `expectedConcepts`, and follow-up directives.
- **Secondary (`OpenAI Realtime API` — `gpt-4o-realtime-preview` / `gpt-realtime`):**
  - Behind common `VoiceProviderAdapter` interface (`connect()`, `sendAudioChunk()`, `interrupt()`, `close()`, `on('transcriptDelta' | 'audioOut' | 'turnComplete' | 'error')`).

### C. VAD, Interruption (Barge-In) & Natural Turn-Taking
1. **Voice Activity Detection:** Use provider `server_vad` (with configurable silence threshold `700ms–1100ms` so candidates can pause and think briefly without being cut off — critical UX improvement over aggressive chatbots!). Expose a `"Hold to think"` / `"Done speaking"` toggle alongside auto-VAD so deliberate engineering pauses aren't prematurely submitted.
2. **Barge-In Interruption:** When client VAD or server VAD detects candidate speech onset while AI audio playback buffer is draining:
   - Immediately clear browser `AudioBufferSourceNode` queue (`<50ms`), stop playback, and emit `{ type: "interrupt" }` to Gemini Live so model truncates remaining response and listens cleanly.

### D. Transcription Sync, Persistence & Reconnect Recovery
- Emit partial user & interviewer transcript deltas over WS for live caption display.
- On `turnComplete`, atomically persist finalized candidate `transcript` + audio duration into `interview_answers` and trigger asynchronous `evaluateAnswer()` rubric evaluation (using verified `005` provenance — voice delivery fluency NEVER overwrites technical correctness!).
- **Reconnect Handling:** Track monotonic `voiceSessionId` + `lastTurnSeq`. On transient drop (`close !== 1000`), client retries with exponential backoff (`500ms, 1s, 2s, 4s`), re-authenticates JWT cookie/Bearer, resumes from last committed `interview_questions.position`, and replays only uncommitted audio buffer (`<= 5s`).
- **Mid-Call Fallback:** If Live Voice WS fails `>2` times or API quota is exhausted mid-interview, seamlessly switch the active room (`InterviewRoom.jsx`) to standard text / WebSpeech mode while preserving all previously answered questions.

### E. Latency Measurement & Conversational Metrics
Record non-invasive telemetry per turn (without storing raw audio!):
- `ws_rtt_ms` (ping/pong)
- `time_to_first_audio_ms` (`TTFA` from candidate turn-end to first AI PCM chunk; target **P50 `< 600ms`**, **P95 `< 1,100ms`**)
- `speech_wpm` (words/minute), `pause_count`, `interruption_count` — surfaced strictly as neutral **Delivery Metrics**, clearly separated from AI rubric correctness scores.

### F. Usage Limits & Privacy Controls
- **Entitlement & Metering (`quotaService.js`):**
  - Free Tier: `voiceEnabled: false` (or optional 1 trial session `<= 5 min` preview; enforce cleanly on backend WS upgrade!). Allow WebSpeech browser dictation + text on Free only if transparently labeled `"Browser Dictation (Free)"`, or align `mockData.js` explicitly.
  - Pro Tier: `60` or `120` real-time voice minutes/month tracked in PostgreSQL (`voice_sessions` + `ai_usage_events`), checked atomically before opening WS and periodically every 60s of active stream.
- **Privacy Controls:**
  - Ephemeral audio stream: PCM chunks forwarded strictly to configured provider over TLS (`wss://`) and discarded immediately in memory — **zero** disk/S3 audio files unless user explicitly toggles opt-in future session replay.
  - Explicit pre-session mic + third-party audio disclosure + `Legal.jsx` update (`Gemini Live` / `OpenAI Realtime` added to Section 2).

---

## 4. Security Implications, Cost, Effort & Acceptance Criteria

- **Database Additions (`007_voice_sessions.sql`):**
  - `voice_sessions (id UUID PK, interview_id FK, user_id FK, provider, model, duration_seconds INT, ttfa_p95_ms INT, status, fallback_reason, created_at, ended_at)`
  - Add `speech_metrics JSONB` on `interview_answers` (WPM, pause count — zero raw audio blobs).
- **Security Implications:**
  - WS upgrade handler MUST verify JWT cookie/Bearer (`token_version` parity!) AND `Origin` header allowlist (`originCheckMiddleware` rules!), verify `interview.user_id === req.user.id`, and cap concurrent open WS connections per user to `1` to prevent billing amplification.
  - Enforce hard max frame size (`64 KB`) and max session duration (`30 min`) auto-close timers.
- **Estimated Cost:**
  - `AudioWaveform` (`AnalyserNode`) upgrade: `$0` / `0` API cost.
  - Live AI Audio at Pro tier (`120 min/mo` cap): Gemini Live ~`$1.50–$3.50 / active Pro user / mo` if fully used (healthy margin on `$15–$19/mo` Pro plan; dangerous uncapped).
- **Development Effort:**
  - Step 1 (Real WebAudio `AnalyserNode` waveform + `voiceEnabled` quota enforcement/honesty): `S` (`1–2 days`).
  - Step 2 (Full Node WS Gateway + Gemini Live + VAD/barge-in + reconnect + fallback): `L` (`10–14 days`).
- **Acceptance Criteria:**
  1. `AudioWaveform` visibly flatlines on mute/silence and spikes accurately with speech input across Chrome & Firefox.
  2. Authenticated user establishes WSS voice session via interview room, hears AI interviewer audio within P95 `<1.1s`, interrupts mid-sentence (`<250ms` playback stop), and sees finalized transcript persisted cleanly.
  3. Disconnecting network mid-answer triggers automatic reconnect without losing interview progress; permanent WS outage falls back to text/WebSpeech without crash.
  4. Free users / depleted Pro minute users receive clean `403 QUOTA_EXCEEDED` upgrade prompt at WS handshake.
- **Priority:** Step 1 `P1` (remove fake waveform + align Free gating); Step 2 `P1/P2` (post-AI intelligence & SaaS billing).

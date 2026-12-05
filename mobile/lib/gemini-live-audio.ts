import { AudioContext } from 'react-native-audio-api';

export type GeminiLiveCredential = {
  ephemeral_token: string;
  expires_at: string;
  model: string;
  voice_name: string;
  websocket_url: string;
};

type CallStatus = 'connecting' | 'listening' | 'speaking' | 'interrupted' | 'ended' | 'error';

type CallCallbacks = {
  onStatus: (status: CallStatus, detail?: string) => void;
  onText?: (text: string) => void;
  onReady?: () => void;
};

const INPUT_RATE = 16000;
const OUTPUT_RATE = 24000;

// Per-voice timbre profiles. Values are cents (100 cents = one semitone).
// Keep these subtle so each Gemini voice retains its identity and intelligibility.
const VOICE_PITCH_CENTS: Record<string, number> = {
  Aoede: 18,
  Kore: 72,
  Puck: 48,
  Charon: -72,
  Fenrir: -30,
  Leda: 60,
  Zephyr: 84,
  Orus: -12,
  Callirrhoe: 24,
  Autonoe: 36,
  Enceladus: -84,
  Iapetus: -42,
  Umbriel: -60,
  Algieba: -18,
  Despina: 54,
  Erinome: 12,
  Algenib: -66,
  Rasalgethi: -24,
  Laomedeia: 42,
  Achernar: -48,
  Alnilam: -6,
  Schedar: -36,
  Gacrux: 6,
  Pulcherrima: 66,
  Achird: 30,
  Zubenelgenubi: -54,
  Vindemiatrix: 78,
  Sadachbia: -78,
  Sadaltager: -90,
  Sulafat: 90,
};

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function encodeBase64(bytes: Uint8Array): string {
  let output = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const hasB = i + 1 < bytes.length;
    const hasC = i + 2 < bytes.length;
    const b = hasB ? bytes[i + 1] : 0;
    const c = hasC ? bytes[i + 2] : 0;
    output += BASE64[a >> 2];
    output += BASE64[((a & 3) << 4) | (b >> 4)];
    output += hasB ? BASE64[((b & 15) << 2) | (c >> 6)] : '=';
    output += hasC ? BASE64[c & 63] : '=';
  }
  return output;
}

function decodeBase64(value: string): Uint8Array {
  const clean = value.replace(/[^A-Za-z0-9+/=]/g, '');
  const output = new Uint8Array(Math.floor((clean.length * 3) / 4) - (clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0));
  let offset = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = BASE64.indexOf(clean[i]);
    const b = BASE64.indexOf(clean[i + 1]);
    const c = clean[i + 2] === '=' ? 0 : BASE64.indexOf(clean[i + 2]);
    const d = clean[i + 3] === '=' ? 0 : BASE64.indexOf(clean[i + 3]);
    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    if (offset < output.length) output[offset++] = (triple >> 16) & 255;
    if (offset < output.length) output[offset++] = (triple >> 8) & 255;
    if (offset < output.length) output[offset++] = triple & 255;
  }
  return output;
}

function resamplePcm16(input: Int16Array, fromRate: number, toRate: number): Int16Array {
  if (fromRate === toRate) return input;
  const outputLength = Math.max(1, Math.floor(input.length * toRate / fromRate));
  const output = new Int16Array(outputLength);
  const ratio = fromRate / toRate;
  for (let i = 0; i < outputLength; i += 1) {
    const position = i * ratio;
    const left = Math.floor(position);
    const right = Math.min(left + 1, input.length - 1);
    const fraction = position - left;
    output[i] = Math.max(-32768, Math.min(32767,
      Math.round(input[left] * (1 - fraction) + input[right] * fraction)));
  }
  return output;
}

export class GeminiLiveConnection {
  private socket: WebSocket | null = null;
  private context: AudioContext | null = null;
  private outputQueue: ReturnType<AudioContext['createBufferQueueSource']> | null = null;
  private callbacks: CallCallbacks;
  private ready = false;
  private closed = false;
  private playbackSpeed = 0.8;
  private pendingTurnBuffers: ReturnType<AudioContext['createBuffer']>[] = [];
  private playbackStarted = false;

  constructor(callbacks: CallCallbacks) {
    this.callbacks = callbacks;
  }

  setPlaybackSpeed(speed: number): void {
    this.playbackSpeed = Math.max(0.3, Math.min(1.1, speed));
    if (this.outputQueue) {
      this.outputQueue.playbackRate.value = this.playbackSpeed;
    }
  }

  connect(credential: GeminiLiveCredential): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!credential.ephemeral_token || !credential.websocket_url) {
        reject(new Error('Gemini Live credentials are incomplete.'));
        return;
      }
      const separator = credential.websocket_url.includes('?') ? '&' : '?';
      const url = credential.websocket_url + separator + 'access_token=' + encodeURIComponent(credential.ephemeral_token);
      this.callbacks.onStatus('connecting', 'Opening secure Gemini Live session…');
      const socket = new WebSocket(url);
      this.socket = socket;
      let setupTimeout: ReturnType<typeof setTimeout> | undefined;
      setupTimeout = setTimeout(() => {
        if (!this.ready) {
          this.callbacks.onStatus('error', 'Gemini Live setup timed out. Check your internet connection and try again.');
          try { socket.close(); } catch { /* socket may already be closed */ }
          reject(new Error('Gemini Live setup timed out after 20 seconds.'));
        }
      }, 20000);
      socket.onopen = () => {
        socket.send(JSON.stringify({
          setup: {
            model: credential.model.startsWith('models/') ? credential.model : `models/${credential.model}`,
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: credential.voice_name
                  }
                }
              }
            },
            realtimeInputConfig: {
              automaticActivityDetection: {
                disabled: false,
                startOfSpeechSensitivity: 'START_SENSITIVITY_LOW',
                endOfSpeechSensitivity: 'END_SENSITIVITY_LOW',
                prefixPaddingMs: 300,
                silenceDurationMs: 1800
              },
              activityHandling: 'NO_INTERRUPTION',
              turnCoverage: 'TURN_INCLUDES_ALL_INPUT'
            }
          }
        }));
      };
            
      socket.onmessage = async (event) => {
        try {
          const data = event.data;
          let raw: string;

          if (typeof data === 'string') {
            raw = data;
          } else if (data && typeof data.text === 'function') {
            // React Native may deliver WebSocket messages as Blob.
            raw = await data.text();
          } else if (data instanceof ArrayBuffer) {
            raw = new TextDecoder().decode(data);
          } else {
            throw new Error(`Unsupported WebSocket message type: ${typeof data}`);
          }

          const message = JSON.parse(raw);

          if (message.error) {
            const detail = message.error.message || 'Gemini Live returned an error.';
            console.error('Gemini Live server error:', message.error);
            this.callbacks.onStatus('error', detail);
            return;
          }

          if (message.setupComplete) {
            if (setupTimeout) clearTimeout(setupTimeout);
            this.ready = true;
            this.context = new AudioContext();
            this.outputQueue = this.context.createBufferQueueSource({ pitchCorrection: true });
            // detune changes pitch independently; playbackRate remains the speech-speed control.
            this.outputQueue.detune.value = VOICE_PITCH_CENTS[credential.voice_name] ?? 0;
            this.outputQueue.playbackRate.value = this.playbackSpeed;
            this.outputQueue.connect(this.context.destination);
            void this.context.resume();
            this.callbacks.onStatus('listening', 'Connected. You can speak now.');
            this.callbacks.onReady?.();
            resolve();
            return;
          }

          if (message.serverContent?.interrupted) {
            this.pendingTurnBuffers = [];
            this.outputQueue?.clearBuffers();
            this.callbacks.onStatus('interrupted', 'Gemini reported an interrupted response.');
          }

          const parts = message.serverContent?.modelTurn?.parts || [];

          for (const part of parts) {
            const audio = part.inlineData?.data;

            if (audio && this.context && this.outputQueue) {
              this.enqueueOutput(audio);
            }

            if (part.text) {
              this.callbacks.onText?.(part.text);
            }
          }
          if (message.serverContent?.turnComplete) this.flushTurnAudio();
          const transcript = message.outputTranscription?.text;

          if (transcript) {
            this.callbacks.onText?.(transcript);
          }

          if (parts.some((part: any) => Boolean(part.inlineData?.data))) {
            this.callbacks.onStatus('speaking', 'Companion is speaking…');
          } else if (message.serverContent?.turnComplete) {
            this.callbacks.onStatus('listening', 'Listening…');
          }

          if (message.goAway) {
            this.callbacks.onStatus('ended', 'Gemini is closing this session.');
          }
        } catch (error) {
          console.error('Gemini Live message parsing failed:', error);
          this.callbacks.onStatus(
            'error',
            `Could not parse Gemini Live response: ${
              error instanceof Error ? error.message : String(error)
            }`
          );
        }
      };

      socket.onerror = () => {
        if (setupTimeout) clearTimeout(setupTimeout);
        const error = new Error('Gemini Live WebSocket connection failed.');
        this.callbacks.onStatus('error', error.message);
        reject(error);
      };
      socket.onclose = (event) => {
        if (setupTimeout) clearTimeout(setupTimeout);
        const wasReady = this.ready;
        this.ready = false;
        if (!wasReady && !this.closed) reject(new Error(event.reason || 'Gemini Live closed before setup completed.'));
        if (!this.closed) {
          const reason = event.reason || 'Gemini Live connection closed.';
          this.callbacks.onStatus('ended', reason);
        }
      };
    });
  }

  sendMicrophoneBuffer(data: ArrayBuffer, sampleRate: number): void {
    if (!this.ready || this.socket?.readyState !== WebSocket.OPEN) return;
    const input = new Int16Array(data);
    const pcm = resamplePcm16(input, sampleRate || INPUT_RATE, INPUT_RATE);
    this.socket.send(JSON.stringify({
      realtimeInput: {
        audio: {
          mimeType: 'audio/pcm;rate=16000',
          data: encodeBase64(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength))
        }
      }
    }));
  }

  private enqueueOutput(encoded: string): void {
    if (!this.context || !this.outputQueue) return;
    const bytes = decodeBase64(encoded);
    const sampleCount = Math.floor(bytes.byteLength / 2);
    if (!sampleCount) return;
    const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, sampleCount);
    // Keep the PCM buffer at its true source rate. Playback speed is controlled
    // by AudioBufferQueueSourceNode.playbackRate, with pitch correction enabled.
    const buffer = this.context.createBuffer(1, sampleCount, OUTPUT_RATE);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i += 1) channel[i] = pcm[i] / 32768;
    this.pendingTurnBuffers.push(buffer);
  }

  private flushTurnAudio(): void {
    if (!this.outputQueue || !this.context || this.pendingTurnBuffers.length === 0) return;
    for (const buffer of this.pendingTurnBuffers) this.outputQueue.enqueueBuffer(buffer);
    this.pendingTurnBuffers = [];
    if (!this.playbackStarted) {
      this.playbackStarted = true;
      // Start immediately after the complete response turn has been queued.
      this.outputQueue.start(this.context.currentTime);
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    this.ready = false;
    this.playbackStarted = false;
    this.pendingTurnBuffers = [];
    try { this.socket?.close(1000, 'Call ended by user'); } catch { /* already closed */ }
    this.socket = null;
    try { this.outputQueue?.stop(); } catch { /* already stopped */ }
    this.outputQueue = null;
    if (this.context) {
      try { await this.context.close(); } catch { /* already closed */ }
      this.context = null;
    }
  }
}

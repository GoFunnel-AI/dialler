import { useSyncExternalStore } from "react";

/**
 * Voicemail Drop store — pub-sub module that persists each rep's pre-recorded
 * voicemail message to localStorage as a base64 data URL. Modelled after
 * `profilePhotos.ts`.
 *
 * Why this exists: when a dial goes to voicemail the setter can hit the
 * `Voicemail Drop` button in the DialerBar and the CRM plays their saved
 * message straight into the call (in production — in this prototype it just
 * logs the action and shows a confirmation). Each rep records their own drop
 * once from Settings → Phone & Voicemail; no shared company-wide drop.
 *
 * Browser mic access is behind a permission prompt and fails cleanly on
 * headless / sandboxed environments, so a `source: "simulated"` fallback is
 * supported: the rep clicks "Save Script Recording" and a short synthesized
 * WAV is stored instead. The DialerBar flow treats either source identically.
 */

const STORAGE_KEY = "lsScaleCrm.voicemailDrops.v1";

export type VoicemailDropSource = "mic" | "simulated";

export interface VoicemailDrop {
  dataUrl: string;
  mimeType: string;
  durationSec: number;
  recordedAtMs: number;
  source: VoicemailDropSource;
}

type DropMap = Record<string, VoicemailDrop>;

function load(): DropMap {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as DropMap) : {};
  } catch {
    return {};
  }
}

function save(map: DropMap) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Likely quota exceeded — drop all but the newest 4 recordings so one
    // long upload never bricks the picker.
    const entries = Object.entries(map).sort(
      (a, b) => b[1].recordedAtMs - a[1].recordedAtMs,
    );
    const trimmed: DropMap = {};
    for (const [name, drop] of entries.slice(0, 4)) trimmed[name] = drop;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      // Give up quietly — the in-memory state still updates.
    }
  }
}

let state: DropMap = load();
const listeners = new Set<() => void>();

function notify() {
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

function getSnapshot(): DropMap {
  return state;
}

export function getVoicemailDrop(name: string): VoicemailDrop | undefined {
  return state[name];
}

export function removeVoicemailDrop(name: string): void {
  if (!(name in state)) return;
  const next = { ...state };
  delete next[name];
  state = next;
  save(state);
  notify();
}

export function setVoicemailDrop(name: string, drop: VoicemailDrop): void {
  state = { ...state, [name]: drop };
  save(state);
  notify();
}

export function useVoicemailDrop(name: string): VoicemailDrop | undefined {
  const map = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return map[name];
}

/**
 * Pick the MediaRecorder MIME type that this browser actually supports,
 * preferring the small webm/opus combo over the fallback mp4/aac.
 */
export function pickRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/mpeg",
    "audio/ogg;codecs=opus",
    "audio/ogg",
  ];
  for (const t of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(t)) return t;
    } catch {
      /* ignore */
    }
  }
  return undefined;
}

export function canRecordWithMic(): boolean {
  if (typeof navigator === "undefined") return false;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
  if (typeof MediaRecorder === "undefined") return false;
  return !!pickRecorderMimeType();
}

/**
 * Build a short synthesized WAV (a faint 440Hz tone fading into silence) so
 * the "Save Script Recording" fallback still gives the rep something they
 * can play back when there is no mic access. Keeps the data URL under ~20KB.
 */
export function buildSimulatedDrop(durationSec = 4): VoicemailDrop {
  const sampleRate = 8000;
  const samples = Math.max(1, Math.round(durationSec * sampleRate));
  const bytesPerSample = 2;
  const dataBytes = samples * bytesPerSample;
  const header = 44;
  const buffer = new ArrayBuffer(header + dataBytes);
  const view = new DataView(buffer);
  function writeAscii(offset: number, s: string) {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  }
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate;
    const envelope = Math.max(0, 1 - t / durationSec);
    const amplitude = 0.12 * envelope;
    const value = Math.round(Math.sin(2 * Math.PI * 440 * t) * amplitude * 32767);
    view.setInt16(header + i * bytesPerSample, value, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  const base64 = typeof btoa !== "undefined" ? btoa(binary) : "";
  return {
    dataUrl: `data:audio/wav;base64,${base64}`,
    mimeType: "audio/wav",
    durationSec,
    recordedAtMs: Date.now(),
    source: "simulated",
  };
}

/**
 * Record audio from the default mic until `stop()` is called. Returns a
 * handle with `stop()` → `Promise<VoicemailDrop>` and `cancel()` which
 * releases the mic track without resolving.
 */
export interface MicRecordingHandle {
  stop(): Promise<VoicemailDrop>;
  cancel(): void;
  startedAtMs: number;
  mimeType: string;
}

export async function startMicRecording(): Promise<MicRecordingHandle> {
  const mimeType = pickRecorderMimeType();
  if (!mimeType) throw new Error("This browser does not support audio recording.");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };
  const startedAtMs = Date.now();
  recorder.start();
  let settled = false;
  return {
    startedAtMs,
    mimeType,
    stop(): Promise<VoicemailDrop> {
      return new Promise((resolve, reject) => {
        if (settled) return reject(new Error("Recording already finished."));
        recorder.onstop = async () => {
          settled = true;
          for (const track of stream.getTracks()) track.stop();
          try {
            const blob = new Blob(chunks, { type: mimeType });
            const dataUrl = await blobToDataUrl(blob);
            const durationSec = Math.max(0.5, (Date.now() - startedAtMs) / 1000);
            resolve({
              dataUrl,
              mimeType,
              durationSec: Number(durationSec.toFixed(2)),
              recordedAtMs: Date.now(),
              source: "mic",
            });
          } catch (e) {
            reject(e instanceof Error ? e : new Error("Could not encode recording."));
          }
        };
        try {
          recorder.stop();
        } catch (e) {
          reject(e instanceof Error ? e : new Error("Stopping recorder failed."));
        }
      });
    },
    cancel() {
      if (settled) return;
      settled = true;
      try {
        recorder.stop();
      } catch {
        /* ignore */
      }
      for (const track of stream.getTracks()) track.stop();
    },
  };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("Blob read failed"));
    reader.readAsDataURL(blob);
  });
}

/** Human-readable duration label for the Settings card ("0:12"). */
export function fmtDropDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/**
 * The exact Voicemail Drop script template that Raff walked through on
 * 17 Dec — rendered on the Settings card with `[NAME]` swapped for the
 * signed-in rep's first name. Two paragraphs; keep whitespace intact.
 */
export const VOICEMAIL_DROP_SCRIPT = `Hey there, it's just [NAME] with Cameron England's team at License & Scale. I saw you potentially clicked on a resource about potentially starting or scaling up your own agency/business? I wasn't sure if this was the correct line so I just dropped you a text to make sure...

Chat soon!`;

export function renderVoicemailDropScript(fullName: string): string {
  const first = (fullName || "").trim().split(/\s+/)[0] || "there";
  return VOICEMAIL_DROP_SCRIPT.replace(/\[NAME\]/g, first);
}

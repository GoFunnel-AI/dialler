import { useSyncExternalStore } from "react";

/**
 * Profile photo store: pub-sub module that persists each team member's uploaded
 * avatar to localStorage as a compressed JPEG data URL. The Avatar component
 * reads from here; the Settings page writes to it through
 * `setProfilePhoto(name, file)` which does a client-side center-crop + resize
 * to 256×256 so the stored URL stays small enough to fit well under the
 * localStorage quota (~5 MB) even for a dozen team members.
 *
 * Changing one photo instantly re-renders every avatar in the app because
 * every Avatar subscribes through `useProfilePhoto(name)`.
 */

const STORAGE_KEY = "lsScaleCrm.profilePhotos.v1";

type PhotoMap = Record<string, string>; // name -> dataURL

function load(): PhotoMap {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as PhotoMap) : {};
  } catch {
    return {};
  }
}

function save(map: PhotoMap) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch (err) {
    // Likely quota exceeded — drop the oldest entries and retry once so a
    // single stuck upload never bricks the picker.
    const keys = Object.keys(map);
    if (keys.length > 1) {
      const trimmed: PhotoMap = {};
      for (let i = Math.max(0, keys.length - 8); i < keys.length; i++) {
        trimmed[keys[i]!] = map[keys[i]!]!;
      }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      } catch {
        // Give up quietly — the in-memory state still updates.
      }
    }
    void err;
  }
}

let state: PhotoMap = load();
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

function getSnapshot(): PhotoMap {
  return state;
}

export function getProfilePhoto(name: string): string | undefined {
  return state[name];
}

export function removeProfilePhoto(name: string): void {
  if (!(name in state)) return;
  const next = { ...state };
  delete next[name];
  state = next;
  save(state);
  notify();
}

export async function setProfilePhoto(name: string, file: File): Promise<void> {
  const dataUrl = await centerCropResize(file, 256, 256, 0.82);
  state = { ...state, [name]: dataUrl };
  save(state);
  notify();
}

export function useProfilePhoto(name: string): string | undefined {
  const map = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return map[name];
}

/** Subscribe to the whole photo map (used by the Settings page list). */
export function useAllProfilePhotos(): PhotoMap {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Center-crop + resize a user-supplied image to a square JPEG data URL.
 * Reads the file with FileReader, decodes into an <img>, then draws the
 * largest centered square into a <canvas> and exports JPEG at the given
 * quality. Keeps the stored string small (~15–30 KB per avatar at 256²).
 */
async function centerCropResize(
  file: File,
  outW: number,
  outH: number,
  quality: number,
): Promise<string> {
  const dataUrl = await readAsDataURL(file);
  const img = await loadImage(dataUrl);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const side = Math.min(srcW, srcH);
  const sx = Math.floor((srcW - side) / 2);
  const sy = Math.floor((srcH - side) / 2);
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, side, side, 0, 0, outW, outH);
  // Prefer JPEG for the smallest footprint on photo content.
  return canvas.toDataURL("image/jpeg", quality);
}

function readAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("File read failed"));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image decode failed"));
    img.src = src;
  });
}

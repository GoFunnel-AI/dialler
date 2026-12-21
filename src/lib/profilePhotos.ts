import { useSyncExternalStore } from "react";

import { supabase } from "./supabase";

/**
 * Profile photo store: each team member's photo, saved for the whole team in
 * `crm_profile_photos` and kept live over Supabase Realtime. The Avatar
 * component reads from here; the Settings page writes through
 * `setProfilePhoto(name, file)`, which center-crops and shrinks the image to a
 * 256x256 JPEG first. A person can change their own photo; an admin can change
 * anyone's (the database decides).
 *
 * Changing one photo re-renders every avatar in the app because every Avatar
 * subscribes through `useProfilePhoto(name)`.
 */

/** Where photos used to live, one browser only. Cleared on sign-in. */
const OLD_STORAGE_KEY = "lsScaleCrm.profilePhotos.v1";
const TABLE = "crm_profile_photos";

type PhotoMap = Record<string, string>; // name -> dataURL

let state: PhotoMap = {};
const listeners = new Set<() => void>();

function notify() {
  for (const l of listeners) l();
}

function put(name: string, dataUrl: string | undefined) {
  if (state[name] === dataUrl) return;
  const next = { ...state };
  if (dataUrl === undefined) delete next[name];
  else next[name] = dataUrl;
  state = next;
  notify();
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

/** Plain words for a refused save. */
function photoError(error: { code?: string; message: string }): Error {
  if (error.code === "42501") return new Error("Only an admin can change someone else's photo.");
  return new Error(`The photo wasn't saved: ${error.message}`);
}

/**
 * Load everyone's photos and follow changes live, while someone is signed in.
 * Returns the stop function (call it on sign-out).
 */
export function startProfilePhotos(): () => void {
  let live = true;
  try {
    localStorage.removeItem(OLD_STORAGE_KEY);
  } catch {
    /* no storage: nothing to clear */
  }
  const channel = supabase
    .channel(`profile-photos-${crypto.randomUUID()}`)
    .on("postgres_changes", { event: "*", schema: "public", table: TABLE }, (payload) => {
      if (payload.eventType === "DELETE") {
        const name = (payload.old as { name?: string }).name;
        if (name) put(name, undefined);
        return;
      }
      const row = payload.new as { name?: string; data_url?: string };
      if (row.name && row.data_url) put(row.name, row.data_url);
    })
    .subscribe();
  void supabase
    .from(TABLE)
    .select("name, data_url")
    .then(({ data, error }) => {
      if (!live) return;
      if (error) {
        console.error("[photos] could not load team photos", error.message);
        return;
      }
      state = Object.fromEntries((data ?? []).map((r: { name: string; data_url: string }) => [r.name, r.data_url]));
      notify();
    });
  return () => {
    live = false;
    void supabase.removeChannel(channel);
    state = {};
    notify();
  };
}

export function getProfilePhoto(name: string): string | undefined {
  return state[name];
}

export async function removeProfilePhoto(name: string): Promise<void> {
  const { data, error } = await supabase.from(TABLE).delete().eq("name", name).select("name");
  if (error) throw photoError(error);
  if (!data?.length) throw new Error("Only an admin can remove someone else's photo.");
  put(name, undefined);
}

export async function setProfilePhoto(name: string, file: File): Promise<void> {
  const dataUrl = await centerCropResize(file, 256, 256, 0.82);
  const { error } = await supabase.from(TABLE).upsert({ name, data_url: dataUrl });
  if (error) throw photoError(error);
  put(name, dataUrl);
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

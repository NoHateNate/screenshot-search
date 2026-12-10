// Folder picking, rescan identity, and the progress labels for a large folder.
// Chrome and Edge hand back a directory handle. Other browsers hand back a
// FileList from <input webkitdirectory>. Both paths key files the same way:
// relative path, size, and lastModified (see planUpdate in files.js).

import { isImageName, normalizePath } from "./files.js";

// Yield often enough that Cancel and the rest of the page stay usable, without
// a timer gap after every single file.
export const YIELD_EVERY = 8;

export function directoryPickerSupported(picker) {
  return typeof picker === "function";
}

// The first segment is the folder the user chose, even when that folder's
// own name starts with a dot. Later dot segments are hidden files and
// hidden subfolders, which the directory walk skips.
export function hasHiddenSegment(path) {
  const parts = normalizePath(path).split("/").filter((part) => part.length > 0);
  return parts.slice(1).some((part) => part.startsWith("."));
}

export function formatCount(value) {
  const digits = String(Math.max(0, Math.trunc(Number(value) || 0)));
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function readingProgressLabel(done, total) {
  return `Reading ${formatCount(done)} of ${formatCount(total)}`;
}

export function listingProgressLabel(found, seen = 0) {
  const images = Math.max(0, Math.trunc(Number(found) || 0));
  const visited = Math.max(0, Math.trunc(Number(seen) || 0));
  if (images === 0 && visited === 0) return "Looking through the folder…";
  if (images === 0) return `Looking through the folder… ${formatCount(visited)} files`;
  const noun = images === 1 ? "image" : "images";
  return `Found ${formatCount(images)} ${noun}…`;
}

export function folderHint({ directoryPicker = false, folderName = "" } = {}) {
  const lead =
    "Choose a folder to index every png, jpg, jpeg, and webp image in it, including subfolders. ";
  const tail = " You can still add files or drop images on the page.";
  if (directoryPicker && folderName) {
    return `${lead}Rescan reads “${folderName}” again and indexes only new or changed pictures. If permission expired, Rescan asks to read the folder. Choose folder picks a different one.${tail}`;
  }
  if (directoryPicker) {
    return `${lead}Rescan checks that folder again and indexes only pictures that are new or changed. This browser remembers the folder, so Rescan works after a restart and asks again if permission expired.${tail}`;
  }
  return `${lead}Choose folder or Rescan asks for the folder again, and pictures already indexed are skipped.${tail}`;
}

export function entryFromFile(file) {
  if (!file || typeof file !== "object") return null;
  const relative = typeof file.webkitRelativePath === "string" ? file.webkitRelativePath : "";
  const name = typeof file.name === "string" ? file.name : "";
  const path = normalizePath(relative || name);
  if (!path || hasHiddenSegment(path) || !isImageName(path)) return null;
  return { path, file };
}

export function yieldToUi() {
  const host = globalThis.scheduler;
  if (host && typeof host.yield === "function") {
    try {
      const pending = host.yield();
      if (pending && typeof pending.then === "function") return pending;
    } catch {
      // A broken scheduler must not stall the walk. A timer still yields.
    }
  }
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

// queryPermission is safe to call without a click. requestPermission has to
// stay inside the click that started the rescan, which is why this is called
// directly from that handler.
export async function ensureReadPermission(handle) {
  if (!handle || typeof handle.queryPermission !== "function") return "granted";
  let permission = await handle.queryPermission({ mode: "read" });
  if (permission === "granted") return "granted";
  if (typeof handle.requestPermission !== "function") return permission || "denied";
  permission = await handle.requestPermission({ mode: "read" });
  return permission || "denied";
}

export async function collectDirectoryImages(root, rootPrefix, options = {}) {
  const { onProgress, isCancelled, yieldNow, yieldEvery = YIELD_EVERY } = options;
  const stop = () => typeof isCancelled === "function" && isCancelled();
  const pending = [];
  let visited = 0;
  let listed = 0;

  async function walk(dir, prefix) {
    if (!dir || typeof dir.entries !== "function") {
      throw new Error("Couldn't read that folder.");
    }
    for await (const [name, child] of dir.entries()) {
      if (stop()) return;
      visited += 1;
      if (!name || String(name).startsWith(".")) continue;
      const path = prefix ? `${prefix}/${name}` : name;
      if (child && child.kind === "directory") {
        await walk(child, path);
        if (stop()) return;
        continue;
      }
      if (!child || child.kind !== "file" || !isImageName(name)) continue;
      pending.push({ path, handle: child });
      listed += 1;
      if (onProgress && (listed === 1 || visited % 25 === 0)) {
        onProgress({ phase: "list", found: listed, seen: visited });
      }
      if (yieldNow && visited % (yieldEvery * 4) === 0) await yieldNow();
    }
  }

  await walk(root, rootPrefix || "");
  if (stop()) return { entries: [], cancelled: true, unreadable: 0 };
  if (onProgress) onProgress({ phase: "list", found: listed, seen: visited });

  const entries = [];
  let unreadable = 0;
  const total = pending.length;
  for (let index = 0; index < pending.length; index += 1) {
    if (stop()) return { entries: [], cancelled: true, unreadable };
    const item = pending[index];
    const done = index + 1;
    if (onProgress) onProgress({ phase: "read", done, total });
    try {
      const file = await item.handle.getFile();
      entries.push({ path: item.path, file, handle: item.handle });
    } catch {
      unreadable += 1;
    }
    if (yieldNow && done % yieldEvery === 0) await yieldNow();
  }
  return { entries, cancelled: false, unreadable };
}

export async function collectInputImages(files, options = {}) {
  const { onProgress, isCancelled, yieldNow, yieldEvery = 40 } = options;
  const stop = () => typeof isCancelled === "function" && isCancelled();
  const list = files || [];
  const totalFiles = Number(list.length) || 0;
  const matched = [];

  for (let index = 0; index < totalFiles; index += 1) {
    if (stop()) return { entries: [], cancelled: true, unreadable: 0 };
    const entry = entryFromFile(list[index]);
    if (entry) matched.push(entry);
    const seen = index + 1;
    if (seen === totalFiles || seen % yieldEvery === 0) {
      if (onProgress) {
        onProgress({ phase: "list", found: matched.length, seen, total: totalFiles });
      }
      if (yieldNow) await yieldNow();
    }
  }
  if (stop()) return { entries: [], cancelled: true, unreadable: 0 };
  const total = matched.length;
  if (onProgress && total > 0) {
    const step = Math.max(yieldEvery, Math.ceil(total / 20));
    for (let done = step; done < total; done += step) {
      if (stop()) return { entries: [], cancelled: true, unreadable: 0 };
      onProgress({ phase: "read", done, total });
      if (yieldNow) await yieldNow();
    }
    if (stop()) return { entries: [], cancelled: true, unreadable: 0 };
    onProgress({ phase: "read", done: total, total });
  }
  return { entries: matched, cancelled: false, unreadable: 0 };
}

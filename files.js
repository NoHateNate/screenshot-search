// Decide which screenshots need OCR. Identity is the relative path (the file's
// name, including folders) plus size plus lastModified.

export const MAX_IMAGES = 2000;
export const MAX_FILE_BYTES = 40 * 1024 * 1024;

// Bump when the text saved for an image would change. Older rows stay
// searchable. Choosing the folder again reads them with the current reader.
export const OCR_VERSION = 2;

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp"]);

export function normalizePath(path) {
  return String(path || "")
    .replaceAll("\\", "/")
    .replace(/^\.\//, "");
}

export function isImageName(name) {
  if (typeof name !== "string") return false;
  const base = normalizePath(name).split("/").pop();
  if (!base || base.startsWith(".")) return false;
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return false;
  return IMAGE_EXTENSIONS.has(base.slice(dot + 1).toLowerCase());
}

// A saved row needs reading again when it is new, failed last time, or its
// size or lastModified changed. The path is compared by the caller.
export function needsOcr(file, previous) {
  if (!previous || previous.error) return true;
  if ((previous.ocrVersion || 1) !== OCR_VERSION) return true;
  return previous.size !== file.size || previous.lastModified !== file.lastModified;
}

export function dedupeByPath(files) {
  const byPath = new Map();
  for (const file of files) {
    const path = normalizePath(file.path);
    if (!path) continue;
    byPath.set(path, { ...file, path });
  }
  return [...byPath.values()];
}

// Merge files into an existing index. Unchanged rows are skipped. New rows
// stop at max so one index stays near MAX_IMAGES. Later paths are the ones
// left out, because the list is sorted by path first.
export function planUpdate(files, indexed = [], max = MAX_IMAGES) {
  const incoming = dedupeByPath(files).sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  );
  const byPath = new Map();
  for (const row of indexed) {
    const path = normalizePath(row.path);
    if (path) byPath.set(path, row);
  }

  const ocr = [];
  const unchanged = [];
  let omitted = 0;
  let count = byPath.size;

  for (const file of incoming) {
    const previous = byPath.get(file.path);
    if (!previous) {
      if (count >= max) {
        omitted += 1;
        continue;
      }
      count += 1;
      byPath.set(file.path, file);
      ocr.push(file);
      continue;
    }
    if (needsOcr(file, previous)) ocr.push(file);
    else unchanged.push(file);
  }

  return { ocr, unchanged, omitted };
}

export function estimateRemainingMs(done, total, elapsedMs) {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0 || done <= 0 || total <= done) return 0;
  return (elapsedMs / done) * (total - done);
}

export function formatRemaining(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const seconds = Math.round(ms / 1000);
  if (seconds < 10) return "a few seconds left";
  if (seconds < 60) return `about ${seconds} seconds left`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return minutes === 1 ? "about 1 minute left" : `about ${minutes} minutes left`;
  }
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  if (rem === 0) return hours === 1 ? "about 1 hour left" : `about ${hours} hours left`;
  return `about ${hours} h ${rem} min left`;
}

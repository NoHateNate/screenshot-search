import { deleteAll, readAll, writeRecord } from "./db.js";
import {
  MAX_FILE_BYTES,
  MAX_IMAGES,
  OCR_VERSION,
  estimateRemainingMs,
  formatRemaining,
  isImageName,
  normalizePath,
  planUpdate,
  readerRefreshReason,
} from "./files.js";
import {
  languageHint,
  languageList,
  languageString,
  normalizeLanguages,
  readStoredLanguages,
  writeStoredLanguages,
} from "./languages.js";
import { createOcrPool, makeThumbnail } from "./ocr.js";
import { searchScreenshots } from "./search.js";

const queryInput = document.querySelector("#query");
const chooseFolderButton = document.querySelector("#choose-folder");
const fileInput = document.querySelector("#file-input");
const fileLabel = document.querySelector("#file-label");
const clearButton = document.querySelector("#clear");
const dropZone = document.querySelector("#drop");
const progressSection = document.querySelector("#progress-section");
const progressEl = document.querySelector("#progress");
const progressBar = document.querySelector("#progress-bar");
const progressLabel = document.querySelector("#progress-label");
const cancelButton = document.querySelector("#cancel");
const noticeEl = document.querySelector("#notice");
const liveEl = document.querySelector("#live");
const countEl = document.querySelector("#index-count");
const resultCountEl = document.querySelector("#result-count");
const emptyEl = document.querySelector("#empty");
const emptyMessage = document.querySelector("#empty-message");
const resultsEl = document.querySelector("#results");
const viewer = document.querySelector("#viewer");
const viewerImg = document.querySelector("#viewer-img");
const viewerTitle = document.querySelector("#viewer-title");
const viewerText = document.querySelector("#viewer-text");
const viewerNote = document.querySelector("#viewer-note");
const viewerClose = document.querySelector("#viewer-close");
const langPicker = document.querySelector("#lang-picker");
const langHint = document.querySelector("#lang-hint");
const langInputs = [...langPicker.querySelectorAll('input[name="ocr-lang"]')];

const folderSupported = typeof window.showDirectoryPicker === "function";

let records = [];
let sessionFiles = new Map();
let query = "";
let busy = false;
let thumbnailUrls = [];
let viewerUrl = "";
let noticeKind = "";
let selectedLangs = ["eng"];
try {
  selectedLangs = readStoredLanguages(localStorage);
} catch {
  selectedLangs = ["eng"];
}

function announce(message) {
  liveEl.textContent = "";
  liveEl.textContent = message;
}

function setNotice(message, kind = "") {
  noticeKind = message ? kind : "";
  noticeEl.hidden = !message;
  noticeEl.textContent = message || "";
}

function refreshMessage(rows, langs) {
  const reason = readerRefreshReason(rows, langs);
  if (reason.version && reason.language) {
    return "Saved text was read by an older version of the reader, with a different set of languages. Choose the same folder again to re-read the images. Search still works on what is already saved.";
  }
  if (reason.version) {
    return "Saved text was read by an older version of the reader. Choose the same folder again to re-read the images. Search still works on what is already saved.";
  }
  if (reason.language) {
    return "Saved text was read with a different set of languages. Choose the same folder again to re-read the images. Search still works on what is already saved.";
  }
  return "";
}

function applyLanguageSelection(codes, store) {
  selectedLangs = normalizeLanguages(codes);
  if (store) {
    try {
      selectedLangs = writeStoredLanguages(localStorage, selectedLangs);
    } catch {
      // The choice still applies for this visit when storage is blocked.
    }
  }
  for (const input of langInputs) input.checked = selectedLangs.includes(input.value);
  langHint.textContent = languageHint(selectedLangs);
  if (!busy && (noticeKind === "" || noticeKind === "stale")) {
    const message = refreshMessage(records, languageString(selectedLangs));
    setNotice(message, message ? "stale" : "");
  }
}

function plural(count, singular, pluralWord) {
  return `${count.toLocaleString()} ${count === 1 ? singular : pluralWord}`;
}

function baseName(path) {
  const parts = String(path || "").split("/");
  return parts[parts.length - 1] || path;
}

function setBusy(on) {
  busy = on;
  chooseFolderButton.disabled = on || !folderSupported;
  fileInput.disabled = on;
  langPicker.disabled = on;
  clearButton.disabled = on || records.length === 0;
  cancelButton.disabled = !on;
  progressSection.hidden = !on;
  if (on) emptyEl.hidden = true;
  if (!on) document.title = "Screenshot search";
}

function rememberFile(path, file) {
  if (file) sessionFiles.set(path, file);
}

async function saveRecord(record) {
  try {
    await writeRecord(record);
    return record;
  } catch {
    if (!record.handle) throw new Error("Could not save this image in the browser.");
  }
  const copy = { ...record };
  delete copy.handle;
  await writeRecord(copy);
  return copy;
}

function upsert(record) {
  const index = records.findIndex((row) => row.path === record.path);
  if (index === -1) records.push(record);
  else records[index] = record;
}

function render() {
  for (const url of thumbnailUrls) URL.revokeObjectURL(url);
  thumbnailUrls = [];

  const hits = searchScreenshots(records, query);
  countEl.textContent = records.length
    ? `${plural(records.length, "screenshot", "screenshots")} indexed`
    : "No screenshots indexed yet";
  clearButton.disabled = busy || records.length === 0;

  const trimmed = query.trim();
  if (!trimmed) {
    resultCountEl.textContent = records.length
      ? plural(records.length, "screenshot", "screenshots")
      : "";
  } else if (hits.length === 0) {
    resultCountEl.textContent = `0 of ${plural(records.length, "screenshot", "screenshots")}`;
  } else {
    resultCountEl.textContent = `${plural(hits.length, "match", "matches")} of ${records.length.toLocaleString()}`;
  }

  resultsEl.replaceChildren();
  if (hits.length === 0) {
    emptyEl.hidden = busy;
    const starting = records.length === 0;
    emptyEl.dataset.state = starting ? "start" : "none";
    emptyMessage.textContent = starting
      ? "Choose a folder of screenshots, or add images, to search the words in them."
      : `No screenshots match “${trimmed}”.`;
    return;
  }

  emptyEl.hidden = true;
  const fragment = document.createDocumentFragment();
  for (const hit of hits) {
    fragment.append(renderCard(hit));
  }
  resultsEl.append(fragment);
}

function renderCard(hit) {
  const { item, segments } = hit;
  const li = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.className = item.error ? "card card-error" : "card";
  button.addEventListener("click", () => {
    openViewer(item).catch(() => {
      setNotice("Couldn't open that image.");
    });
  });

  if (item.thumbnail) {
    const img = document.createElement("img");
    const url = URL.createObjectURL(item.thumbnail);
    thumbnailUrls.push(url);
    img.src = url;
    img.alt = "";
    img.decoding = "async";
    img.loading = "lazy";
    button.append(img);
  } else {
    const placeholder = document.createElement("span");
    placeholder.className = "placeholder";
    placeholder.textContent = "No preview";
    button.append(placeholder);
  }

  const name = document.createElement("span");
  name.className = "name";
  name.textContent = item.name || baseName(item.path);
  button.append(name);

  if (segments.length > 0) {
    const snippet = document.createElement("span");
    snippet.className = "snippet";
    fillSegments(snippet, segments);
    button.append(snippet);
  }

  if (hit.matchQuality === "fuzzy") {
    const note = document.createElement("span");
    note.className = "close-match";
    note.textContent = "Close match";
    button.append(note);
  }

  if (item.error) {
    const error = document.createElement("span");
    error.className = "error-line";
    error.textContent = item.error;
    button.append(error);
  }

  li.append(button);
  return li;
}

function fillSegments(node, segments) {
  for (const segment of segments) {
    if (segment.match) {
      const mark = document.createElement("mark");
      mark.textContent = segment.text;
      node.append(mark);
    } else {
      node.append(segment.text);
    }
  }
}

async function openViewer(item) {
  if (viewerUrl) URL.revokeObjectURL(viewerUrl);
  viewerUrl = "";
  viewerImg.removeAttribute("src");
  viewerTitle.textContent = item.name || baseName(item.path);
  viewerText.textContent = item.error || item.text || "No text found in this image.";
  viewerNote.hidden = true;
  viewerNote.textContent = "";

  const sessionFile = sessionFiles.get(item.path);
  let file = sessionFile || null;
  if (!file && item.handle && typeof item.handle.getFile === "function") {
    let permission = "granted";
    if (typeof item.handle.queryPermission === "function") {
      permission = await item.handle.queryPermission({ mode: "read" });
      if (permission !== "granted" && typeof item.handle.requestPermission === "function") {
        permission = await item.handle.requestPermission({ mode: "read" });
      }
    }
    if (permission === "granted") file = await item.handle.getFile();
  }

  if (file) {
    viewerUrl = URL.createObjectURL(file);
    viewerImg.src = viewerUrl;
    viewerImg.alt = `Full image ${item.name || ""}`.trim();
  } else if (item.thumbnail) {
    viewerUrl = URL.createObjectURL(item.thumbnail);
    viewerImg.src = viewerUrl;
    viewerImg.alt = `Thumbnail of ${item.name || "a screenshot"}`;
    viewerNote.hidden = false;
    viewerNote.textContent = "Showing the saved thumbnail. Add the file again to open the full image.";
  } else {
    viewerImg.alt = "";
  }

  if (!viewer.open) viewer.showModal();
  viewerClose.focus();
}

function showProgress(done, total, label) {
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  progressBar.style.width = `${percent}%`;
  progressEl.setAttribute("aria-valuenow", String(percent));
  progressEl.setAttribute("aria-valuetext", label);
  progressLabel.textContent = label;
  document.title = `${label} · Screenshot search`;
}

async function readOne(pool, item, isCancelled, langs) {
  if (isCancelled()) return false;
  const record = {
    path: item.path,
    name: baseName(item.path),
    size: item.size,
    lastModified: item.lastModified,
    text: "",
    thumbnail: null,
    width: 0,
    height: 0,
    error: null,
    ocrVersion: OCR_VERSION,
    ocrLangs: langs,
    indexedAt: Date.now(),
  };
  if (item.handle) record.handle = item.handle;

  try {
    const thumb = await makeThumbnail(item.file);
    record.thumbnail = thumb.blob;
    record.width = thumb.width;
    record.height = thumb.height;
  } catch {
    record.error = "This file isn't a readable image.";
  }

  if (!record.error) {
    try {
      if (isCancelled()) return false;
      record.text = await pool.recognize(item.file);
      if (isCancelled()) return false;
    } catch {
      if (isCancelled()) return false;
      record.error = "Couldn't read the text in this image.";
    }
  }

  const saved = await saveRecord(record);
  upsert(saved);
  return true;
}

async function indexEntries(entries) {
  if (busy) return;
  const images = [];
  let oversized = 0;
  for (const entry of entries) {
    const path = normalizePath(entry.path || entry.file?.name || "");
    if (!entry.file || !isImageName(path)) continue;
    if (entry.file.size > MAX_FILE_BYTES) {
      oversized += 1;
      continue;
    }
    images.push({
      path,
      size: entry.file.size,
      lastModified: entry.file.lastModified,
      file: entry.file,
      handle: entry.handle || null,
    });
  }

  if (images.length === 0 && oversized === 0) {
    setNotice("No png, jpg, jpeg, or webp images were found.");
    announce("No images were found.");
    return;
  }

  const langs = languageString(selectedLangs);
  const plan = planUpdate(images, records, MAX_IMAGES, langs);
  for (const image of images) rememberFile(image.path, image.file);

  const notes = [];
  if (plan.omitted > 0) {
    notes.push(
      `This index stops at ${MAX_IMAGES.toLocaleString()} images. ${plural(plan.omitted, "image was", "images were")} left out.`,
    );
  }
  if (oversized > 0) {
    notes.push(`${plural(oversized, "image was", "images were")} skipped because they are over 40 MB.`);
  }
  if (notes.length) setNotice(notes.join(" "), "info");
  else setNotice("");

  if (plan.ocr.length === 0) {
    if (!notes.length) {
      const stale = refreshMessage(records, langs);
      if (stale) setNotice(stale, "stale");
    }
    announce(
      notes[0]
        || (plan.unchanged.length ? "Those images are already indexed." : "Nothing new to read."),
    );
    render();
    return;
  }

  const pool = createOcrPool(undefined, langs);
  let cancelled = false;
  const onCancel = () => {
    cancelled = true;
    cancelButton.disabled = true;
    progressLabel.textContent = "Stopping…";
    pool.terminate();
  };
  cancelButton.addEventListener("click", onCancel);
  setBusy(true);
  showProgress(0, plan.ocr.length, `Loading ${languageList(langs)}…`);

  const started = performance.now();
  let done = 0;
  let failed = 0;
  try {
    await pool.ready();
    if (cancelled) throw new Error("cancelled");
    let cursor = 0;
    const takeNext = async () => {
      while (!cancelled) {
        const index = cursor;
        cursor += 1;
        if (index >= plan.ocr.length) return;
        const saved = await readOne(pool, plan.ocr[index], () => cancelled, langs);
        if (!saved || cancelled) return;
        done += 1;
        if (records.find((row) => row.path === plan.ocr[index].path)?.error) failed += 1;
        const remaining = formatRemaining(
          estimateRemainingMs(done, plan.ocr.length, performance.now() - started),
        );
        showProgress(
          done,
          plan.ocr.length,
          remaining ? `${done} of ${plan.ocr.length} · ${remaining}` : `${done} of ${plan.ocr.length}`,
        );
      }
    };
    await Promise.all(Array.from({ length: pool.size }, () => takeNext()));
  } catch (error) {
    if (!cancelled && done === 0) {
      setNotice("Couldn't start the text reader. Serve this folder from a local web server, not a file:// link.", "error");
      announce("Couldn't start the text reader.");
    } else if (!cancelled) {
      setNotice(error?.message || "Indexing stopped because of an error.", "error");
    }
  } finally {
    cancelButton.removeEventListener("click", onCancel);
    await pool.terminate();
    setBusy(false);
    if (noticeKind === "") {
      const stale = refreshMessage(records, langs);
      if (stale) setNotice(stale, "stale");
    }
    render();
    if (cancelled) {
      announce(`Stopped after ${done} of ${plan.ocr.length}.`);
    } else if (done > 0 || plan.unchanged.length > 0) {
      const parts = [`Indexed ${plural(done, "image", "images")}`];
      if (plan.unchanged.length) parts.push(`skipped ${plan.unchanged.length} unchanged`);
      if (failed) parts.push(`${failed} could not be read`);
      announce(`${parts.join(", ")}.`);
    }
  }
}

async function walkDirectory(handle, prefix, out) {
  for await (const [name, child] of handle.entries()) {
    if (name.startsWith(".")) continue;
    const path = prefix ? `${prefix}/${name}` : name;
    if (child.kind === "file") {
      if (!isImageName(name)) continue;
      const file = await child.getFile();
      out.push({ path, file, handle: child });
    } else if (child.kind === "directory") {
      await walkDirectory(child, path, out);
    }
  }
}

function readEntry(entry, prefix) {
  return new Promise((resolve) => {
    if (!entry) {
      resolve([]);
      return;
    }
    if (entry.isFile) {
      entry.file(
        (file) => {
          const path = prefix ? `${prefix}/${file.name}` : file.name;
          resolve([{ path, file }]);
        },
        () => resolve([]),
      );
      return;
    }
    if (!entry.isDirectory || typeof entry.createReader !== "function") {
      resolve([]);
      return;
    }
    const reader = entry.createReader();
    const dirPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    const children = [];
    const readBatch = () => {
      reader.readEntries(
        async (batch) => {
          if (!batch.length) {
            resolve(children);
            return;
          }
          for (const child of batch) {
            children.push(...(await readEntry(child, dirPath)));
          }
          readBatch();
        },
        () => resolve(children),
      );
    };
    readBatch();
  });
}

async function entriesFromDrop(dataTransfer) {
  const items = [...(dataTransfer.items || [])];
  const collected = [];
  let sawEntry = false;
  for (const item of items) {
    const entry = typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null;
    if (!entry) continue;
    sawEntry = true;
    collected.push(...(await readEntry(entry, "")));
  }
  if (sawEntry) return collected;
  return [...(dataTransfer.files || [])].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
}

function entriesFromFileList(fileList) {
  return [...fileList].map((file) => ({
    path: file.webkitRelativePath || file.name,
    file,
  }));
}

if (!folderSupported) {
  chooseFolderButton.disabled = true;
  fileLabel.classList.add("primary");
  document.querySelector("#folder-hint").textContent =
    "Choosing a whole folder needs Chrome or Edge, which this browser does not provide. Add files, or drop images on the page.";
}

chooseFolderButton.addEventListener("click", async () => {
  if (!folderSupported || busy) return;
  try {
    const root = await window.showDirectoryPicker({ mode: "read" });
    const entries = [];
    await walkDirectory(root, root.name, entries);
    await indexEntries(entries);
  } catch (error) {
    if (error && error.name === "AbortError") return;
    setNotice("Couldn't read that folder.");
    announce("Couldn't read that folder.");
  }
});

fileInput.addEventListener("change", async () => {
  const entries = entriesFromFileList(fileInput.files || []);
  fileInput.value = "";
  if (entries.length === 0) return;
  await indexEntries(entries);
});

clearButton.addEventListener("click", async () => {
  if (busy || records.length === 0) return;
  const ok = window.confirm("Clear the saved index? This does not delete the screenshot files.");
  if (!ok) return;
  try {
    await deleteAll();
  } catch {
    setNotice("Couldn't clear the saved index.");
    return;
  }
  records = [];
  sessionFiles = new Map();
  query = "";
  queryInput.value = "";
  setNotice("");
  announce("Index cleared.");
  render();
});

function syncQuery() {
  const next = queryInput.value;
  if (next === query) return;
  query = next;
  render();
}

queryInput.addEventListener("input", syncQuery);
queryInput.addEventListener("search", syncQuery);
queryInput.addEventListener("change", syncQuery);
queryInput.addEventListener("compositionend", syncQuery);

document.querySelector("#search-form").addEventListener("submit", (event) => {
  event.preventDefault();
  syncQuery();
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") return;
  event.preventDefault();
  queryInput.focus();
});

dropZone.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    fileInput.click();
  }
});

for (const target of [document, dropZone]) {
  target.addEventListener("dragover", (event) => {
    event.preventDefault();
    dropZone.classList.add("hot");
  });
  target.addEventListener("dragleave", () => {
    dropZone.classList.remove("hot");
  });
}

document.addEventListener("drop", async (event) => {
  event.preventDefault();
  dropZone.classList.remove("hot");
  if (busy) return;
  const entries = await entriesFromDrop(event.dataTransfer);
  await indexEntries(entries);
});

langPicker.addEventListener("change", () => {
  if (busy) return;
  const picked = langInputs.filter((input) => input.checked).map((input) => input.value);
  applyLanguageSelection(picked, true);
});

viewerClose.addEventListener("click", () => viewer.close());
viewer.addEventListener("close", () => {
  if (viewerUrl) URL.revokeObjectURL(viewerUrl);
  viewerUrl = "";
  viewerImg.removeAttribute("src");
});

try {
  records = await readAll();
  records.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
} catch {
  records = [];
  setNotice("This browser blocked local storage, so the index can't be saved.", "error");
}
applyLanguageSelection(selectedLangs);
render();

if ("serviceWorker" in navigator) {
  try {
    navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {});
  } catch {
    // The app still works online when registration is blocked.
  }
}

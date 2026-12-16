import { deleteAll, readAll, readSavedFolder, writeRecord, writeSavedFolder } from "./db.js";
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
  collectDirectoryImages,
  collectInputImages,
  directoryPickerSupported,
  ensureReadPermission,
  folderHint,
  listingProgressLabel,
  readingProgressLabel,
  yieldToUi,
} from "./folder.js";
import {
  INSTALL_INSTRUCTIONS,
  isAndroidApp,
  currentDisplayMode,
  isInstalledDisplay,
  shortcutAction,
} from "./install.js";
import {
  languageHint,
  languageList,
  languageString,
  languagesOnHand,
  normalizeLanguages,
  offlineLanguageMessage,
  readStoredLanguages,
  writeStoredLanguages,
} from "./languages.js";
import { createOcrPool, makeThumbnail } from "./ocr.js";
import { searchScreenshots } from "./search.js";

const queryInput = document.querySelector("#query");
const chooseFolderButton = document.querySelector("#choose-folder");
const rescanButton = document.querySelector("#rescan-folder");
const folderInput = document.querySelector("#folder-input");
const folderHintEl = document.querySelector("#folder-hint");
const installButton = document.querySelector("#install-app");
const installHint = document.querySelector("#install-hint");
const fileInput = document.querySelector("#file-input");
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

const directoryPicker = directoryPickerSupported(window.showDirectoryPicker);

let records = [];
let sessionFiles = new Map();
let savedFolder = null;
let folderMemoryNote = "";
let installPrompt = null;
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

function updateFolderControls() {
  const remembered = Boolean(savedFolder && savedFolder.handle);
  rescanButton.disabled = busy || (directoryPicker && !remembered);
  if (remembered && savedFolder.name) {
    rescanButton.setAttribute("aria-label", `Rescan ${savedFolder.name}`);
  } else {
    rescanButton.removeAttribute("aria-label");
  }
  folderHintEl.textContent = folderHint({
    directoryPicker,
    folderName: remembered ? savedFolder.name : "",
  });
}

function setBusy(on) {
  busy = on;
  chooseFolderButton.disabled = on;
  fileInput.disabled = on;
  langPicker.disabled = on;
  clearButton.disabled = on || records.length === 0;
  cancelButton.disabled = !on;
  progressSection.hidden = !on;
  if (on) emptyEl.hidden = true;
  if (!on) document.title = "Screenshot search";
  updateFolderControls();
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

async function indexEntries(entries, extraNotes = []) {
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

  const notes = extraNotes.filter((note) => note);
  if (images.length === 0 && oversized === 0) {
    const empty = "No png, jpg, jpeg, or webp images were found.";
    setNotice(notes.length ? `${notes.join(" ")} ${empty}` : empty);
    announce(notes[0] || "No images were found.");
    render();
    return;
  }

  const langs = languageString(selectedLangs);
  const plan = planUpdate(images, records, MAX_IMAGES, langs);
  for (const image of images) rememberFile(image.path, image.file);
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

  const poolHolder = { pool: null };
  let cancelled = false;
  const probeAbort = new AbortController();
  const onCancel = () => {
    cancelled = true;
    probeAbort.abort();
    cancelButton.disabled = true;
    progressLabel.textContent = "Stopping…";
    if (poolHolder.pool) poolHolder.pool.terminate();
  };
  cancelButton.addEventListener("click", onCancel);
  setBusy(true);
  showProgress(0, plan.ocr.length, `Loading ${languageList(langs)}…`);

  const started = performance.now();
  let done = 0;
  let failed = 0;
  let readable = langs;
  try {
    const hand = await languagesOnHand(langs, { signal: probeAbort.signal });
    if (cancelled) throw new Error("cancelled");
    if (hand.missing.length > 0) {
      const message = offlineLanguageMessage(hand.missing, hand.ready);
      setNotice(message, "info");
      announce(message);
    }
    if (hand.ready.length === 0) return;
    readable = languageString(hand.ready);
    showProgress(0, plan.ocr.length, `Loading ${languageList(readable)}…`);
    const pool = createOcrPool(undefined, readable);
    poolHolder.pool = pool;
    await pool.ready();
    if (cancelled) throw new Error("cancelled");
    let cursor = 0;
    const takeNext = async () => {
      while (!cancelled) {
        const index = cursor;
        cursor += 1;
        if (index >= plan.ocr.length) return;
        const saved = await readOne(pool, plan.ocr[index], () => cancelled, readable);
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
    if (cancelled || error?.message === "cancelled") {
      // Stopped by the user. The finally block returns the page to normal.
    } else if (done === 0 && noticeKind !== "info") {
      setNotice("Couldn't start the text reader. Serve this folder from a local web server, not a file:// link.", "error");
      announce("Couldn't start the text reader.");
    } else if (noticeKind !== "info") {
      setNotice(error?.message || "Indexing stopped because of an error.", "error");
    }
  } finally {
    cancelButton.removeEventListener("click", onCancel);
    if (poolHolder.pool) await poolHolder.pool.terminate();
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

function reportRead(update) {
  if (!update) return;
  if (update.phase === "read") {
    showProgress(update.done, update.total, readingProgressLabel(update.done, update.total));
    return;
  }
  const label = listingProgressLabel(update.found, update.seen);
  if (update.total) showProgress(update.seen || 0, update.total, label);
  else showProgress(0, 0, label);
}

async function readThenIndex(read) {
  if (busy) return;
  let cancelled = false;
  const onCancel = () => {
    cancelled = true;
    cancelButton.disabled = true;
    progressLabel.textContent = "Stopping…";
  };
  cancelButton.addEventListener("click", onCancel);
  setBusy(true);
  showProgress(0, 0, listingProgressLabel(0));
  let result = null;
  let failed = null;
  try {
    result = await read(() => cancelled);
  } catch (error) {
    failed = error;
  }
  cancelButton.removeEventListener("click", onCancel);
  const note = folderMemoryNote;
  folderMemoryNote = "";
  if (failed) {
    setBusy(false);
    if (note) setNotice(note, "info");
    throw failed;
  }
  if (!result || result.cancelled) {
    setBusy(false);
    if (note) setNotice(note, "info");
    announce("Stopped reading the folder.");
    render();
    return;
  }
  const notes = [];
  if (note) notes.push(note);
  if (result.unreadable > 0) {
    notes.push(
      `${plural(result.unreadable, "image was", "images were")} skipped because they could not be opened.`,
    );
  }
  setBusy(false);
  await indexEntries(result.entries, notes);
}

async function scanDirectory(root) {
  await readThenIndex((isCancelled) =>
    collectDirectoryImages(root, root.name, {
      isCancelled,
      onProgress: reportRead,
      yieldNow: yieldToUi,
    }),
  );
}

async function scanInputFiles(fileList) {
  await readThenIndex((isCancelled) =>
    collectInputImages(fileList, {
      isCancelled,
      onProgress: reportRead,
      yieldNow: yieldToUi,
    }),
  );
}

async function rememberFolder(handle) {
  savedFolder = { name: handle.name || "folder", handle };
  updateFolderControls();
  folderMemoryNote = "";
  try {
    await writeSavedFolder({ name: savedFolder.name, handle });
  } catch {
    folderMemoryNote =
      "This folder can be rescanned until you reload. The browser did not keep it for next time.";
  }
}

function couldNotReadFolder() {
  setBusy(false);
  setNotice("Couldn't read that folder.");
  announce("Couldn't read that folder.");
}

async function chooseFolder() {
  if (busy) return;
  if (!directoryPicker) {
    folderInput.click();
    return;
  }
  let root;
  try {
    root = await window.showDirectoryPicker({ mode: "read" });
  } catch (error) {
    if (error && error.name === "AbortError") return;
    couldNotReadFolder();
    return;
  }
  await rememberFolder(root);
  await scanDirectory(root);
}

async function rescanFolder() {
  if (busy) return;
  if (!directoryPicker) {
    folderInput.click();
    return;
  }
  const handle = savedFolder && savedFolder.handle;
  if (!handle) return;
  // Ask for permission inside this click. queryPermission runs first, and
  // Chrome keeps the user gesture for the requestPermission that follows it.
  const permission = await ensureReadPermission(handle);
  if (permission !== "granted") {
    setNotice("Rescan needs permission to read that folder. Try again and allow access.");
    announce("Rescan needs permission to read that folder.");
    return;
  }
  await scanDirectory(handle);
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

chooseFolderButton.addEventListener("click", () => {
  chooseFolder().catch((error) => {
    if (error && error.name === "AbortError") return;
    couldNotReadFolder();
  });
});

rescanButton.addEventListener("click", () => {
  rescanFolder().catch((error) => {
    if (error && error.name === "AbortError") return;
    setBusy(false);
    if (error && error.name === "NotFoundError") {
      setNotice("That folder is no longer available. Choose it again.");
      announce("That folder is no longer available.");
      return;
    }
    if (error && error.name === "NotAllowedError") {
      setNotice("Rescan needs permission to read that folder. Try again and allow access.");
      announce("Rescan needs permission to read that folder.");
      return;
    }
    couldNotReadFolder();
  });
});

folderInput.addEventListener("change", () => {
  const files = folderInput.files;
  const snapshot = [];
  for (let index = 0; index < (files ? files.length : 0); index += 1) snapshot.push(files[index]);
  folderInput.value = "";
  if (snapshot.length === 0) return;
  scanInputFiles(snapshot).catch((error) => {
    if (error && error.name === "AbortError") return;
    couldNotReadFolder();
  });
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

function installedNow() {
  return isInstalledDisplay(
    currentDisplayMode((query) => window.matchMedia(query)),
    window.navigator.standalone === true,
  );
}

function syncInstallButton() {
  const installed = installedNow();
  installButton.hidden = installed;
  if (installed) installHint.hidden = true;
}

function showInstallInstructions() {
  installHint.textContent = INSTALL_INSTRUCTIONS;
  installHint.hidden = false;
}

installButton.addEventListener("click", () => {
  if (installButton.hidden) return;
  if (!installPrompt) {
    showInstallInstructions();
    return;
  }
  const promptEvent = installPrompt;
  installPrompt = null;
  installHint.hidden = true;
  Promise.resolve(promptEvent.prompt())
    .then(() => promptEvent.userChoice)
    .then((choice) => {
      if (choice && choice.outcome === "accepted") installButton.hidden = true;
    })
    .catch(() => {
      showInstallInstructions();
    });
});

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  syncInstallButton();
});

window.addEventListener("appinstalled", () => {
  installPrompt = null;
  installButton.hidden = true;
  installHint.hidden = true;
});

try {
  window.matchMedia("(display-mode: standalone)").addEventListener("change", syncInstallButton);
  window.matchMedia("(display-mode: window-controls-overlay)").addEventListener("change", syncInstallButton);
} catch {
  // The button still hides when display-mode is already standalone.
}

function applyShortcut() {
  const action = shortcutAction(window.location.search);
  if (!action) return;
  const panel = document.querySelector("#app");
  if (panel && typeof panel.scrollIntoView === "function") panel.scrollIntoView();
  if (action === "search") queryInput.focus();
  if (action === "add-folder") chooseFolderButton.focus();
}

const downloadSection = document.querySelector("#download");
if (downloadSection && isAndroidApp(window.navigator.userAgent)) downloadSection.hidden = true;

syncInstallButton();
updateFolderControls();

try {
  records = await readAll();
  records.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
} catch {
  records = [];
  setNotice("This browser blocked local storage, so the index can't be saved.", "error");
}

try {
  const stored = await readSavedFolder();
  if (stored && stored.handle && typeof stored.handle.entries === "function") {
    savedFolder = {
      name: stored.name || stored.handle.name || "folder",
      handle: stored.handle,
    };
  }
} catch {
  // Choosing the folder again still works when the handle cannot be read back.
}

applyLanguageSelection(selectedLangs);
updateFolderControls();
render();
applyShortcut();

if ("serviceWorker" in navigator) {
  try {
    navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {});
  } catch {
    // The app still works online when registration is blocked.
  }
}

// Languages the on-device reader can use. English is the default.
// The choice is stored in localStorage under LANGUAGE_STORAGE_KEY as a JSON
// array of codes, in the order below, for example ["eng","spa"].
// OCR joins the same codes with "+", for example "eng+spa".
// A language file is fetched only when a worker is started with that code.

export const LANGUAGE_STORAGE_KEY = "screenshot-search-ocr-languages";

export const OCR_LANGUAGES = [
  { code: "eng", label: "English" },
  { code: "spa", label: "Spanish" },
  { code: "fra", label: "French" },
  { code: "por", label: "Portuguese" },
  { code: "deu", label: "German" },
];

const CODES = OCR_LANGUAGES.map((lang) => lang.code);
const KNOWN = new Set(CODES);

function labelFor(code) {
  return OCR_LANGUAGES.find((lang) => lang.code === code).label;
}

function joinLabels(labels) {
  if (labels.length <= 1) return labels[0] || "";
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")}, and ${labels[labels.length - 1]}`;
}

// Unknown codes are dropped. An empty selection falls back to English.
// The result follows OCR_LANGUAGES order, so English stays first when it is on.
export function normalizeLanguages(codes) {
  let list = [];
  if (Array.isArray(codes)) list = codes;
  else if (typeof codes === "string") list = codes.split(/[+\s,]+/);
  else return ["eng"];
  const seen = new Set();
  for (const raw of list) {
    const code = String(raw || "").trim().toLowerCase();
    if (KNOWN.has(code)) seen.add(code);
  }
  const ordered = CODES.filter((code) => seen.has(code));
  return ordered.length > 0 ? ordered : ["eng"];
}

export function languageString(codes) {
  return normalizeLanguages(codes).join("+");
}

export function languageList(codes) {
  return joinLabels(normalizeLanguages(codes).map(labelFor));
}

export function languageHint(codes) {
  const selected = normalizeLanguages(codes);
  const selectedLabels = selected.map(labelFor);
  const offLabels = OCR_LANGUAGES.filter((lang) => !selected.includes(lang.code)).map((lang) => lang.label);
  const reading = `Reading ${joinLabels(selectedLabels)}.`;
  if (offLabels.length === 0) {
    return `${reading} Each selected language file loads when you index. Nothing else is downloaded.`;
  }
  const stay = offLabels.length === 1 ? "stays" : "stay";
  const pronoun = offLabels.length === 1 ? "it" : "them";
  return `${reading} ${joinLabels(offLabels)} ${stay} unloaded until you check ${pronoun}. A language file downloads from this site the first time you index with it on, then stays available offline.`;
}

// How long to wait for a language file before treating it as unavailable.
// A missing file must not leave indexing stuck on "Loading…".
export const LANGUAGE_PROBE_MS = 10000;

export function languageDataUrl(code) {
  return new URL(`./vendor/tessdata/${code}.traineddata.gz`, import.meta.url);
}

// True when this browser can read the file now: from the network, or from the
// service worker after it was downloaded once. A hang or a failed fetch is false.
export async function languageFileAvailable(code, {
  fetchImpl = globalThis.fetch,
  timeoutMs = LANGUAGE_PROBE_MS,
  signal,
} = {}) {
  if (signal && signal.aborted) return false;
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("timeout"));
    }, timeoutMs);
  });
  const cancelled = new Promise((_resolve, reject) => {
    if (!signal) return;
    const fail = () => reject(new Error("aborted"));
    if (signal.aborted) fail();
    else signal.addEventListener("abort", fail, { once: true });
  });
  // A service worker can keep fetch() pending after abort. The race still ends.
  const request = Promise.resolve()
    .then(() => fetchImpl(languageDataUrl(code), { signal: controller.signal }))
    .then(async (response) => {
      if (response && response.body && typeof response.body.cancel === "function") {
        try {
          await response.body.cancel();
        } catch {
          // The body can already be closed. The status is what matters.
        }
      }
      return Boolean(response && response.ok);
    });
  request.catch(() => {});
  try {
    return await Promise.race([request, timeout, cancelled]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

// ready is the selected languages this browser can read right now.
// missing is the rest. Order follows the checkboxes.
export async function languagesOnHand(codes, options) {
  const selected = normalizeLanguages(codes);
  const checks = await Promise.all(selected.map(async (code) => ({
    code,
    ok: await languageFileAvailable(code, options),
  })));
  return {
    ready: checks.filter((item) => item.ok).map((item) => item.code),
    missing: checks.filter((item) => !item.ok).map((item) => item.code),
  };
}

export function offlineLanguageMessage(missing, ready) {
  const names = languageList(missing);
  const verb = normalizeLanguages(missing).length === 1 ? "needs" : "need";
  const lead = `${names} ${verb} to be downloaded once while you are online.`;
  if (!ready || ready.length === 0) {
    return `${lead} Indexing did not start. Search still works on text already saved in this browser.`;
  }
  return `${lead} Indexing continues with ${languageList(ready)}.`;
}

// Rejects calls that are still running when cancel() is used. OCR uses this so
// Cancel can leave a worker that never answers, without the page waiting on it.
export function createCallGuard() {
  let generation = 0;
  let waiters = [];

  function guard(promise, onLate) {
    const token = generation;
    return new Promise((resolve, reject) => {
      if (token !== generation) {
        reject(new Error("cancelled"));
        return;
      }
      let settled = false;
      const waiter = {
        reject(error) {
          if (settled) return;
          settled = true;
          reject(error);
        },
      };
      waiters.push(waiter);
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        waiters = waiters.filter((item) => item !== waiter);
        fn(value);
      };
      Promise.resolve(promise).then(
        (value) => {
          if (token !== generation && typeof onLate === "function") {
            try {
              onLate(value);
            } catch {
              // Releasing a late worker must not surface as an unhandled error.
            }
          }
          finish(resolve, value);
        },
        (error) => finish(reject, error),
      );
    });
  }

  function cancel() {
    generation += 1;
    const pending = waiters;
    waiters = [];
    const error = new Error("cancelled");
    for (const waiter of pending) waiter.reject(error);
  }

  function isCurrent(token) {
    return token === generation;
  }

  function capture() {
    return generation;
  }

  return { guard, cancel, isCurrent, capture };
}

export function readStoredLanguages(storage) {
  let raw = null;
  try {
    raw = storage.getItem(LANGUAGE_STORAGE_KEY);
  } catch {
    return ["eng"];
  }
  if (raw == null || raw === "") return ["eng"];
  try {
    return normalizeLanguages(JSON.parse(raw));
  } catch {
    return normalizeLanguages(raw);
  }
}

export function writeStoredLanguages(storage, codes) {
  const normalized = normalizeLanguages(codes);
  storage.setItem(LANGUAGE_STORAGE_KEY, JSON.stringify(normalized));
  return normalized;
}

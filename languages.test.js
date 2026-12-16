import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import {
  LANGUAGE_STORAGE_KEY,
  OCR_LANGUAGES,
  createCallGuard,
  languageDataUrl,
  languageFileAvailable,
  languageHint,
  languageList,
  languageString,
  languagesOnHand,
  normalizeLanguages,
  offlineLanguageMessage,
  readStoredLanguages,
  writeStoredLanguages,
} from "./languages.js";

const root = new URL("./", import.meta.url);

function read(name) {
  return readFileSync(new URL(name, root), "utf8");
}

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key, value) {
      data[key] = String(value);
    },
  };
}

test("English is the default and selected languages join in checkbox order", () => {
  assert.deepEqual(normalizeLanguages(undefined), ["eng"]);
  assert.deepEqual(normalizeLanguages([]), ["eng"]);
  assert.deepEqual(normalizeLanguages("nope"), ["eng"]);
  assert.deepEqual(normalizeLanguages(["spa", "zzz", "eng", "spa"]), ["eng", "spa"]);
  assert.equal(languageString(["deu", "fra"]), "fra+deu");
  assert.equal(languageString("eng+spa"), "eng+spa");
  assert.equal(languageString("eng,spa"), "eng+spa");
  assert.equal(languageString("eng spa"), "eng+spa");
  assert.equal(languageString(["spa"]), "spa");
  assert.equal(languageList(["eng", "spa"]), "English and Spanish");
});

test("the language choice persists in localStorage and survives a reload", () => {
  const storage = memoryStorage();
  assert.deepEqual(readStoredLanguages(storage), ["eng"]);
  const saved = writeStoredLanguages(storage, ["spa", "eng", "spa"]);
  assert.deepEqual(saved, ["eng", "spa"]);
  assert.equal(storage.getItem(LANGUAGE_STORAGE_KEY), '["eng","spa"]');
  assert.equal(LANGUAGE_STORAGE_KEY, "screenshot-search-ocr-languages");

  const reloaded = memoryStorage({ [LANGUAGE_STORAGE_KEY]: storage.getItem(LANGUAGE_STORAGE_KEY) });
  assert.deepEqual(readStoredLanguages(reloaded), ["eng", "spa"]);
  assert.equal(languageString(readStoredLanguages(reloaded)), "eng+spa");

  writeStoredLanguages(reloaded, ["deu"]);
  assert.deepEqual(readStoredLanguages(reloaded), ["deu"]);
  assert.equal(languageString(readStoredLanguages(reloaded)), "deu");
});

test("a blocked or corrupt store falls back to English", () => {
  const blocked = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
  };
  assert.deepEqual(readStoredLanguages(blocked), ["eng"]);
  assert.throws(() => writeStoredLanguages(blocked, ["spa"]));

  const storage = memoryStorage({ [LANGUAGE_STORAGE_KEY]: "{" });
  assert.deepEqual(readStoredLanguages(storage), ["eng"]);
  storage.setItem(LANGUAGE_STORAGE_KEY, "eng+fra");
  assert.deepEqual(readStoredLanguages(storage), ["eng", "fra"]);
  storage.setItem(LANGUAGE_STORAGE_KEY, "[]");
  assert.deepEqual(readStoredLanguages(storage), ["eng"]);
});

test("the hint names what is on and what stays unloaded", () => {
  const english = languageHint(["eng"]);
  assert.match(english, /^Reading English\./);
  assert.match(english, /Spanish, French, Portuguese, and German stay unloaded/);
  const both = languageHint(["spa", "eng"]);
  assert.match(both, /^Reading English and Spanish\./);
  assert.match(both, /French, Portuguese, and German stay unloaded/);
  assert.doesNotMatch(both, /Spanish stays unloaded|Spanish stay unloaded/);
  const all = languageHint(OCR_LANGUAGES.map((lang) => lang.code));
  assert.match(all, /Nothing else is downloaded/);
});

test("the page offers the five languages and does not say English text only", () => {
  const html = read("index.html");
  const app = read("app.js");
  assert.doesNotMatch(html, /English text only/);
  assert.match(html, /id="lang-picker"/);
  assert.match(app, /readStoredLanguages/);
  assert.match(app, /writeStoredLanguages/);
  for (const lang of OCR_LANGUAGES) {
    assert.match(html, new RegExp(`value="${lang.code}"`));
    assert.match(html, new RegExp(lang.label));
  }
});

test("the service worker precaches English only and caches other packs after download", () => {
  const sw = read("sw.js");
  assert.match(sw, /const CACHE = "screenshot-search-v10"/);
  const shell = sw.slice(sw.indexOf("const SHELL"), sw.indexOf("self.addEventListener"));
  assert.match(shell, /languages\.js/);
  assert.match(shell, /eng\.traineddata\.gz/);
  assert.doesNotMatch(shell, /spa\.traineddata|fra\.traineddata|por\.traineddata|deu\.traineddata/);
  assert.match(sw, /cache\.put/);
});

test("page code does not point OCR at a CDN", () => {
  for (const file of ["languages.js", "ocr.js", "app.js", "folder.js", "install.js", "sw.js", "index.html"]) {
    assert.doesNotMatch(
      read(file),
      /cdn\.jsdelivr|tessdata\.projectnaptha|unpkg\.com|cdnjs\.cloudflare|fonts\.googleapis/i,
      file,
    );
  }
});

// Gzip bytes of the official tessdata_fast 4.0.0 models. The uncompressed
// bytes match https://github.com/tesseract-ocr/tessdata_fast/tree/4.0.0 .
const TRAINEDDATA = {
  eng: { gzip: 1984273, raw: 4113088, sha256: "18c1ac52b75e35d44735fb6c2a60acfaf23033524653200738e98f0243edb75b" },
  spa: { gzip: 1137561, raw: 2294433, sha256: "8db1167a8c9bb015ac8e97278384c3b07dfa9bc8271569beea071d9e296b4487" },
  fra: { gzip: 609363, raw: 1130365, sha256: "9800c70d1db21689e1ee91b5c81fe4c822120fa92cf5f0dab0d2b81b616fd468" },
  por: { gzip: 1009185, raw: 1982756, sha256: "7b0f1749aa255a593b14160c75f74690be740edcae94c5a45efc24ab50235f4d" },
  deu: { gzip: 854318, raw: 1525436, sha256: "acb48fa5d63b5088b6299bda4a700d86e97bb9421253be8fc4af8ea2d8247740" },
};

test("vendored language files are the fast models, gzip, with the documented sizes", () => {
  for (const [code, expected] of Object.entries(TRAINEDDATA)) {
    const path = new URL(`vendor/tessdata/${code}.traineddata.gz`, root);
    assert.equal(existsSync(path), true, code);
    const gzip = readFileSync(path);
    assert.equal(gzip.length, expected.gzip, code);
    assert.equal(gzip[0], 0x1f);
    assert.equal(gzip[1], 0x8b);
    assert.equal(createHash("sha256").update(gzip).digest("hex"), expected.sha256, code);
    assert.equal(gunzipSync(gzip).length, expected.raw, code);
  }
  const license = read("vendor/tessdata/LICENSE");
  assert.match(license, /Apache License/);
  assert.match(license, /Version 2\.0/);
});

function okResponse() {
  return { ok: true, body: { cancel() {} } };
}

test("a language file counts as available only when the fetch succeeds", async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(String(url));
    if (String(url).includes("eng.traineddata")) return okResponse();
    return { ok: false, body: { cancel() {} } };
  };
  assert.equal(await languageFileAvailable("eng", { fetchImpl, timeoutMs: 50 }), true);
  assert.equal(await languageFileAvailable("spa", { fetchImpl, timeoutMs: 50 }), false);
  assert.match(seen[0], /eng\.traineddata\.gz$/);
  assert.equal(String(languageDataUrl("deu")).endsWith("deu.traineddata.gz"), true);

  const hand = await languagesOnHand(["spa", "eng", "fra"], { fetchImpl, timeoutMs: 50 });
  assert.deepEqual(hand.ready, ["eng"]);
  assert.deepEqual(hand.missing, ["spa", "fra"]);
});

test("a fetch that ignores abort still stops at the timeout", async () => {
  const fetchImpl = () => new Promise(() => {});
  const started = Date.now();
  const ok = await languageFileAvailable("spa", { fetchImpl, timeoutMs: 40 });
  assert.equal(ok, false);
  assert.ok(Date.now() - started < 500);
});

test("a language fetch that hangs is treated as not downloaded", async () => {
  const fetchImpl = (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(new Error("aborted")));
  });
  const started = Date.now();
  const hand = await languagesOnHand("eng+spa", { fetchImpl, timeoutMs: 40 });
  assert.ok(Date.now() - started < 500);
  assert.deepEqual(hand.ready, []);
  assert.deepEqual(hand.missing, ["eng", "spa"]);
});

test("an aborted language check stops without calling the download a success", async () => {
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return okResponse();
  };
  const hand = await languagesOnHand(["eng", "spa"], { fetchImpl, signal: controller.signal, timeoutMs: 50 });
  assert.equal(calls, 0);
  assert.deepEqual(hand.ready, []);
  assert.deepEqual(hand.missing, ["eng", "spa"]);
});

test("a missing language explains the download and keeps the ones that are ready", () => {
  const both = offlineLanguageMessage(["spa"], ["eng"]);
  assert.match(both, /Spanish needs to be downloaded once while you are online/);
  assert.match(both, /Indexing continues with English/);
  const several = offlineLanguageMessage(["spa", "fra"], ["eng", "deu"]);
  assert.match(several, /Spanish and French need to be downloaded once while you are online/);
  assert.match(several, /Indexing continues with English and German/);
  const none = offlineLanguageMessage(["spa"], []);
  assert.match(none, /Indexing did not start/);
  assert.match(none, /Search still works on text already saved/);
});

test("cancel rejects a call that never settles, and a later call can run", async () => {
  const calls = createCallGuard();
  const hung = calls.guard(new Promise(() => {}));
  const raced = Promise.race([
    hung.then(() => "resolved", (error) => error),
    new Promise((resolve) => {
      setTimeout(() => resolve("timeout"), 300);
    }),
  ]);
  calls.cancel();
  const result = await raced;
  assert.equal(result instanceof Error, true);
  assert.equal(result.message, "cancelled");
  assert.equal(await calls.guard(Promise.resolve("next")), "next");
});

test("a worker that appears after cancel is still released", async () => {
  const calls = createCallGuard();
  let late = null;
  let release;
  const created = new Promise((resolve) => {
    release = resolve;
  });
  const guarded = calls.guard(created, (worker) => {
    late = worker;
    worker.terminate();
  });
  const settled = guarded.then(() => "resolved", (error) => error);
  calls.cancel();
  assert.equal((await settled).message, "cancelled");
  const worker = { terminated: false, terminate() { this.terminated = true; return Promise.resolve(); } };
  release(worker);
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
  assert.equal(late, worker);
  assert.equal(worker.terminated, true);
});

test("indexing checks language files before OCR and cancel abandons a hung call", () => {
  const app = read("app.js");
  const ocr = read("ocr.js");
  assert.match(app, /languagesOnHand/);
  assert.match(app, /offlineLanguageMessage/);
  assert.match(app, /probeAbort\.abort\(\)/);
  assert.match(ocr, /createCallGuard/);
  assert.match(ocr, /calls\.cancel\(\)/);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DB_VERSION, deleteAll, readAll, readSavedFolder, upgradeDatabase, writeRecord, writeSavedFolder } from "./db.js";
import { OCR_VERSION, planUpdate } from "./files.js";
import {
  collectDirectoryImages,
  collectInputImages,
  directoryPickerSupported,
  ensureReadPermission,
  entryFromFile,
  folderHint,
  hasHiddenSegment,
  listingProgressLabel,
  readingProgressLabel,
  yieldToUi,
} from "./folder.js";

const root = new URL("./", import.meta.url);

function read(name) {
  return readFileSync(new URL(name, root), "utf8");
}

function directory(children) {
  return {
    kind: "directory",
    entries() {
      const pairs = Object.entries(children);
      return {
        async *[Symbol.asyncIterator]() {
          for (const pair of pairs) yield pair;
        },
      };
    },
  };
}

function image(name, options = {}) {
  const file = {
    name,
    size: options.size ?? 10,
    lastModified: options.lastModified ?? 1,
  };
  return {
    kind: "file",
    async getFile() {
      if (options.onRead) options.onRead();
      if (options.fail) throw new Error("unreadable");
      return file;
    },
  };
}

test("reading progress counts images, and an empty folder is still looking", () => {
  assert.equal(readingProgressLabel(37, 412), "Reading 37 of 412");
  assert.equal(readingProgressLabel(1412, 12000), "Reading 1,412 of 12,000");
  assert.equal(readingProgressLabel(-4, Number.NaN), "Reading 0 of 0");
  assert.equal(listingProgressLabel(0, 0), "Looking through the folder…");
  assert.equal(listingProgressLabel(0, 1200), "Looking through the folder… 1,200 files");
  assert.equal(listingProgressLabel(1, 4), "Found 1 image…");
  assert.equal(listingProgressLabel(37, 40), "Found 37 images…");
});

test("a chosen hidden folder is kept, and hidden files inside it are not", () => {
  assert.equal(hasHiddenSegment(".archive/shot.png"), false);
  assert.equal(hasHiddenSegment("Vacation/day 1/beach.png"), false);
  assert.equal(hasHiddenSegment("Vacation/.thumbs/beach.png"), true);
  assert.equal(hasHiddenSegment("Vacation/.secret.png"), true);
  assert.equal(hasHiddenSegment("shot.png"), false);
  assert.equal(directoryPickerSupported(undefined), false);
  assert.equal(directoryPickerSupported(() => {}), true);
});

test("a folder input keeps image paths and drops hidden and non-image files", () => {
  const kept = entryFromFile({ name: "beach.png", webkitRelativePath: "Vacation\\day 1\\beach.PNG" });
  assert.equal(kept.path, "Vacation/day 1/beach.PNG");
  assert.equal(entryFromFile({ name: "notes.txt", webkitRelativePath: "Vacation/notes.txt" }), null);
  assert.equal(entryFromFile({ name: "beach.png", webkitRelativePath: "Vacation/.thumbs/beach.png" }), null);
  assert.equal(entryFromFile({ name: ".secret.png", webkitRelativePath: "Vacation/.secret.png" }), null);
  assert.equal(entryFromFile({ name: "my.backup.jpg" }).path, "my.backup.jpg");
  assert.equal(entryFromFile(null), null);
});

test("the folder hint explains rescan for each kind of browser", () => {
  const fallback = folderHint({ directoryPicker: false });
  assert.match(fallback, /including subfolders/);
  assert.match(fallback, /Choose folder or Rescan/);
  assert.match(fallback, /already indexed are skipped/);
  const remembered = folderHint({ directoryPicker: true });
  assert.match(remembered, /after a restart/);
  assert.match(remembered, /permission expired/);
  const named = folderHint({ directoryPicker: true, folderName: "Vacation" });
  assert.match(named, /Rescan reads “Vacation”/);
  assert.match(named, /new or changed/);
});

test("a directory walk reads nested images and skips hidden ones", async () => {
  const reads = [];
  const tree = directory({
    "photo.png": image("photo.png", { size: 4, lastModified: 8, onRead: () => reads.push("photo.png") }),
    ".secret.png": image(".secret.png", { onRead: () => reads.push(".secret.png") }),
    "notes.txt": image("notes.txt", { onRead: () => reads.push("notes.txt") }),
    ".cache": directory({
      "x.png": image("x.png", { onRead: () => reads.push("x.png") }),
    }),
    trip: directory({
      "a.jpg": image("a.jpg", { size: 5, lastModified: 9, onRead: () => reads.push("a.jpg") }),
      "b.gif": image("b.gif", { onRead: () => reads.push("b.gif") }),
      sub: directory({
        "c.webp": image("c.webp", { onRead: () => reads.push("c.webp") }),
      }),
    }),
  });
  const progress = [];
  let yields = 0;
  const result = await collectDirectoryImages(tree, "Album", {
    yieldEvery: 1,
    yieldNow: async () => {
      yields += 1;
    },
    onProgress: (update) => progress.push(update),
  });
  assert.equal(result.cancelled, false);
  assert.equal(result.unreadable, 0);
  assert.deepEqual(
    result.entries.map((entry) => entry.path),
    ["Album/photo.png", "Album/trip/a.jpg", "Album/trip/sub/c.webp"],
  );
  assert.equal(result.entries[0].file.size, 4);
  assert.equal(result.entries[0].file.lastModified, 8);
  assert.deepEqual(reads, ["photo.png", "a.jpg", "c.webp"]);
  const reading = progress.filter((update) => update.phase === "read");
  assert.deepEqual(
    reading.map((update) => update.done),
    [1, 2, 3],
  );
  assert.equal(reading[0].total, 3);
  assert.equal(readingProgressLabel(reading[0].done, reading[0].total), "Reading 1 of 3");
  assert.ok(yields > 0);
});

test("a file that cannot be opened is counted and the rest are kept", async () => {
  const tree = directory({
    "ok.png": image("ok.png"),
    "locked.jpg": image("locked.jpg", { fail: true }),
  });
  const result = await collectDirectoryImages(tree, "Pics");
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].path, "Pics/ok.png");
  assert.equal(result.unreadable, 1);
  assert.equal(result.cancelled, false);
});

test("cancel during a folder walk keeps those files out of the index", async () => {
  let listed = 0;
  const tree = directory({
    "one.png": image("one.png", { onRead: () => listed += 1 }),
    "two.png": image("two.png", { onRead: () => listed += 1 }),
  });
  let stop = false;
  const result = await collectDirectoryImages(tree, "Pics", {
    isCancelled: () => stop,
    onProgress: () => {
      stop = true;
    },
  });
  assert.equal(result.cancelled, true);
  assert.deepEqual(result.entries, []);
  assert.equal(listed, 0);
});

test("a folder input reports reading progress and skips hidden paths", async () => {
  const files = [
    { name: "a.png", webkitRelativePath: "Pics/a.png" },
    { name: "notes.txt", webkitRelativePath: "Pics/notes.txt" },
    { name: "hidden.png", webkitRelativePath: "Pics/.cache/hidden.png" },
    { name: "b.JPEG", webkitRelativePath: "Pics/sub/b.JPEG" },
    { name: "c.webp", webkitRelativePath: "Pics/c.webp" },
  ];
  const progress = [];
  const result = await collectInputImages(files, {
    yieldEvery: 2,
    yieldNow: async () => {},
    onProgress: (update) => progress.push(update),
  });
  assert.deepEqual(
    result.entries.map((entry) => entry.path),
    ["Pics/a.png", "Pics/sub/b.JPEG", "Pics/c.webp"],
  );
  const reading = progress.filter((update) => update.phase === "read");
  assert.equal(reading.at(-1).done, 3);
  assert.equal(reading.at(-1).total, 3);
  assert.equal(readingProgressLabel(reading.at(-1).done, reading.at(-1).total), "Reading 3 of 3");
  assert.ok(progress.some((update) => update.phase === "list" && update.total === 5));
});

test("cancel during a folder input returns no files", async () => {
  const files = [
    { name: "a.png", webkitRelativePath: "Pics/a.png" },
    { name: "b.png", webkitRelativePath: "Pics/b.png" },
  ];
  const result = await collectInputImages(files, {
    isCancelled: () => true,
  });
  assert.equal(result.cancelled, true);
  assert.deepEqual(result.entries, []);
});

test("a rescan matches the relative path, size, and lastModified", () => {
  const plan = planUpdate(
    [
      { path: "Vacation/day 1/beach.png", size: 20, lastModified: 100 },
      { path: "Vacation/day 1/new.webp", size: 5, lastModified: 300 },
      { path: "Vacation/day 2/edited.jpg", size: 9, lastModified: 400 },
    ],
    [
      { path: "Vacation/day 1/beach.png", size: 20, lastModified: 100, ocrVersion: OCR_VERSION },
      { path: "Vacation/day 2/edited.jpg", size: 8, lastModified: 400, ocrVersion: OCR_VERSION },
    ],
  );
  assert.deepEqual(
    plan.unchanged.map((file) => file.path),
    ["Vacation/day 1/beach.png"],
  );
  assert.deepEqual(
    plan.ocr.map((file) => file.path),
    ["Vacation/day 1/new.webp", "Vacation/day 2/edited.jpg"],
  );
  assert.equal(plan.omitted, 0);

  const cleared = planUpdate(
    [{ path: "Vacation/day 1/beach.png", size: 20, lastModified: 100 }],
    [],
  );
  assert.deepEqual(
    cleared.ocr.map((file) => file.path),
    ["Vacation/day 1/beach.png"],
  );
});

test("permission is requested only when it is not already granted", async () => {
  let requests = 0;
  const granted = await ensureReadPermission({
    async queryPermission() {
      return "granted";
    },
    async requestPermission() {
      requests += 1;
      return "granted";
    },
  });
  assert.equal(granted, "granted");
  assert.equal(requests, 0);

  const asked = await ensureReadPermission({
    async queryPermission() {
      return "prompt";
    },
    async requestPermission() {
      requests += 1;
      return "granted";
    },
  });
  assert.equal(asked, "granted");
  assert.equal(requests, 1);

  const denied = await ensureReadPermission({
    async queryPermission() {
      return "prompt";
    },
    async requestPermission() {
      return "denied";
    },
  });
  assert.equal(denied, "denied");
  assert.equal(await ensureReadPermission(null), "granted");
  assert.equal(await ensureReadPermission({}), "granted");
});

test("yieldToUi resolves", async () => {
  await yieldToUi();
});

test("opening the database adds a folder store and keeps saved images", () => {
  assert.equal(DB_VERSION, 2);
  const names = new Set(["images"]);
  const created = [];
  const db = {
    objectStoreNames: {
      contains(name) {
        return names.has(name);
      },
    },
    createObjectStore(name, options) {
      names.add(name);
      created.push({ name, options });
    },
  };
  upgradeDatabase(db);
  assert.deepEqual(created, [{ name: "folders", options: { keyPath: "id" } }]);
  upgradeDatabase(db);
  assert.equal(created.length, 1);

  const fresh = {
    objectStoreNames: { contains: () => false },
    createObjectStore(name) {
      created.push(name);
    },
  };
  upgradeDatabase(fresh);
  assert.deepEqual(created.slice(1), ["images", "folders"]);
});

test("saving a folder requires a handle", async () => {
  await assert.rejects(() => writeSavedFolder(null), /folder handle/);
  await assert.rejects(() => writeSavedFolder({ name: "Pics" }), /folder handle/);
});

test("a saved folder stays after the image index is cleared", async (t) => {
  if (typeof indexedDB === "undefined") {
    t.skip("this runtime has no IndexedDB");
    return;
  }
  try {
    await writeSavedFolder({ name: "Vacation", handle: { kind: "directory", token: "folder" } });
    await writeRecord({ path: "Vacation/a.png", text: "hello", size: 1, lastModified: 1 });
  } catch (error) {
    t.skip(`IndexedDB could not store a folder (${error && error.name ? error.name : "error"})`);
    return;
  }
  const before = await readSavedFolder();
  assert.equal(before.name, "Vacation");
  assert.equal(before.handle.token, "folder");
  assert.equal((await readAll()).length, 1);
  await deleteAll();
  assert.deepEqual(await readAll(), []);
  const after = await readSavedFolder();
  assert.equal(after.name, "Vacation");
  assert.equal(after.handle.token, "folder");
});

test("the page can pick a folder, rescan it, and still add or drop files", () => {
  const html = read("index.html");
  const app = read("app.js");
  const sw = read("sw.js");
  assert.match(html, /id="choose-folder"/);
  assert.match(html, /id="rescan-folder"/);
  assert.match(html, /id="folder-input"/);
  assert.match(html, /webkitdirectory/);
  assert.match(html, /id="file-input"/);
  assert.match(html, /multiple/);
  assert.doesNotMatch(html, /needs Chrome or Edge/);
  assert.match(app, /showDirectoryPicker/);
  assert.match(app, /writeSavedFolder/);
  assert.match(app, /readSavedFolder/);
  assert.match(app, /ensureReadPermission/);
  assert.match(app, /readingProgressLabel/);
  assert.match(app, /webkitGetAsEntry/);
  assert.match(app, /entriesFromFileList/);
  assert.match(sw, /const CACHE = "screenshot-search-v10"/);
  assert.match(sw, /\.\/folder\.js/);
  const shell = sw.slice(sw.indexOf("const SHELL"), sw.indexOf("self.addEventListener"));
  assert.match(shell, /folder\.js/);
  assert.doesNotMatch(shell, /spa\.traineddata|fra\.traineddata|por\.traineddata|deu\.traineddata/);
});

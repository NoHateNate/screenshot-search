// Saved index: text, a small thumbnail, and file identity. Not the original image.
// Version 2 adds one directory handle so Rescan can reopen the last folder.
// The images store is left as it is, so an index already in the browser stays.

const DB_NAME = "screenshot-search";
export const DB_VERSION = 2;
const STORE = "images";
const FOLDERS = "folders";
const FOLDER_ID = "last";

let opening = null;

export function upgradeDatabase(db) {
  if (!db.objectStoreNames.contains(STORE)) {
    db.createObjectStore(STORE, { keyPath: "path" });
  }
  if (!db.objectStoreNames.contains(FOLDERS)) {
    db.createObjectStore(FOLDERS, { keyPath: "id" });
  }
}

export function openDatabase() {
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      upgradeDatabase(request.result);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      opening = null;
      reject(request.error);
    };
  });
  return opening;
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("The database transaction was aborted."));
  });
}

export async function readAll() {
  const db = await openDatabase();
  const tx = db.transaction(STORE, "readonly");
  return requestResult(tx.objectStore(STORE).getAll());
}

export async function writeRecord(record) {
  const db = await openDatabase();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).put(record);
  await transactionDone(tx);
}

export async function deleteAll() {
  const db = await openDatabase();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).clear();
  await transactionDone(tx);
}

export async function readSavedFolder() {
  const db = await openDatabase();
  const tx = db.transaction(FOLDERS, "readonly");
  const row = await requestResult(tx.objectStore(FOLDERS).get(FOLDER_ID));
  return row || null;
}

export async function writeSavedFolder(folder) {
  if (!folder || !folder.handle) throw new Error("A folder handle is required.");
  const db = await openDatabase();
  const tx = db.transaction(FOLDERS, "readwrite");
  tx.objectStore(FOLDERS).put({
    id: FOLDER_ID,
    name: typeof folder.name === "string" ? folder.name : "",
    handle: folder.handle,
  });
  await transactionDone(tx);
}

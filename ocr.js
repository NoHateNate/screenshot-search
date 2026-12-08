// English OCR through tesseract.js. Recognition runs in that library's Web Worker.
// A second worker is used on machines with at least four cores so a long index
// does not sit on a single core. Image bytes are scaled down before recognition.

import Tesseract from "./vendor/tesseract/tesseract.esm.min.js";

export const OCR_MAX_EDGE = 1280;

const WORKER_OPTIONS = {
  workerPath: new URL("./vendor/tesseract/worker.min.js", import.meta.url).href,
  corePath: new URL("./vendor/tesseract/core/", import.meta.url).href,
  langPath: new URL("./vendor/tessdata/", import.meta.url).href,
  workerBlobURL: false,
  gzip: true,
};

export function defaultPoolSize() {
  const cores = typeof navigator === "undefined" ? 1 : navigator.hardwareConcurrency || 1;
  return cores >= 4 ? 2 : 1;
}

export async function imageForOcr(source, maxEdge = OCR_MAX_EDGE) {
  const bitmap = await createImageBitmap(source);
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height, 1));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas =
      typeof OffscreenCanvas === "function"
        ? new OffscreenCanvas(width, height)
        : Object.assign(document.createElement("canvas"), { width, height });
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    return canvas;
  } finally {
    if (typeof bitmap.close === "function") bitmap.close();
  }
}

export function createOcrEngine() {
  let worker = null;
  let generation = 0;

  async function engine() {
    if (worker) return worker;
    const token = generation;
    const created = await Tesseract.createWorker("eng", 1, WORKER_OPTIONS);
    if (token !== generation) {
      await created.terminate().catch(() => {});
      throw new Error("cancelled");
    }
    await created.setParameters({
      tessedit_pageseg_mode: Tesseract.PSM.SPARSE_TEXT,
      user_defined_dpi: "300",
    });
    if (token !== generation) {
      await created.terminate().catch(() => {});
      throw new Error("cancelled");
    }
    worker = created;
    return created;
  }

  return {
    ready() {
      return engine().then(() => {});
    },
    async recognize(source) {
      const canvas = await imageForOcr(source);
      const current = await engine();
      const result = await current.recognize(canvas, {}, { text: true });
      return String(result?.data?.text || "").trim();
    },
    async terminate() {
      generation += 1;
      const current = worker;
      worker = null;
      if (!current) return;
      try {
        await current.terminate();
      } catch {
        // The worker is already gone.
      }
    },
  };
}

export function createOcrPool(size = defaultPoolSize()) {
  const engines = Array.from({ length: Math.max(1, size) }, () => createOcrEngine());
  const tails = engines.map(() => Promise.resolve());
  let next = 0;

  return {
    size: engines.length,
    ready() {
      return Promise.all(engines.map((engine) => engine.ready()));
    },
    recognize(source) {
      const index = next;
      next = (next + 1) % engines.length;
      const run = tails[index].then(() => engines[index].recognize(source));
      tails[index] = run.then(
        () => {},
        () => {},
      );
      return run;
    },
    terminate() {
      return Promise.all(engines.map((engine) => engine.terminate()));
    },
  };
}

export async function makeThumbnail(source, maxEdge = 360) {
  const bitmap = await createImageBitmap(source);
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height, 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error("Could not make a thumbnail."));
      }, "image/jpeg", 0.72);
    });
    return { blob, width: bitmap.width, height: bitmap.height };
  } finally {
    if (typeof bitmap.close === "function") bitmap.close();
  }
}

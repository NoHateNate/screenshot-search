import { languageString } from "../languages.js";
import { OCR_MAX_EDGE, createOcrPool } from "../ocr.js";

const PAGES = [
  ["Lantern notes", "Ship the export button", "Review is blocked on tests", "Stand-up at 9:30"],
  ["Inbox", "Build 184 passed", "3 comments on the draft", "Reminder set for Friday"],
  ["Invoice 1042", "Amount due 48.00", "Status: paid", "Method: card"],
  ["Deploy preview", "Timeout after 30s", "Retry from the logs", "Checked on this machine"],
  ["Calendar", "Design review Thursday", "Room B", "Bring the mockups"],
  ["Settings", "Language: English", "Theme follows the system", "Notifications off"],
  ["Grocery list", "Oats, salt, cocoa", "Store closes at 6", "Oat bars need honey"],
  ["Error dialog", "Could not save the file", "Disk is full", "Free some space and retry"],
];

function paintSample(canvas, index) {
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#f4f0e6";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#1f1a14";
  ctx.fillRect(0, 0, canvas.width, 64);
  ctx.fillStyle = "#f4f0e6";
  ctx.font = "24px sans-serif";
  ctx.fillText(PAGES[index % PAGES.length][0], 28, 40);
  ctx.fillStyle = "#1f1a14";
  ctx.font = "32px sans-serif";
  const lines = PAGES[index % PAGES.length];
  for (let i = 1; i < lines.length; i += 1) {
    ctx.fillText(lines[i], 48, 140 + (i - 1) * 64);
  }
  ctx.font = "20px sans-serif";
  ctx.fillStyle = "#5c564c";
  ctx.fillText(`Synthetic sample ${index + 1}`, 48, canvas.height - 48);
}

function canvasBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not encode a sample image."));
    }, "image/png");
  });
}

async function makeSamples(count) {
  const samples = [];
  for (let i = 0; i < count; i += 1) {
    const canvas = document.createElement("canvas");
    canvas.width = 1280;
    canvas.height = 720;
    paintSample(canvas, i);
    samples.push(await canvasBlob(canvas));
  }
  return samples;
}

function sampleCount() {
  const params = new URLSearchParams(location.search);
  const parsed = Number(params.get("n"));
  if (Number.isInteger(parsed) && parsed > 0 && parsed <= 50) return parsed;
  return 6;
}

async function run() {
  const button = document.querySelector("#run");
  const output = document.querySelector("#result");
  button.disabled = true;
  output.textContent = "Running…";
  const count = sampleCount();
  const langs = languageString(new URLSearchParams(location.search).get("lang") || "eng");
  const pool = createOcrPool(undefined, langs);
  const report = {
    langs,
    sampleCount: count,
    imageWidth: 1280,
    imageHeight: 720,
    ocrMaxEdge: OCR_MAX_EDGE,
    workers: pool.size,
    hardwareConcurrency: navigator.hardwareConcurrency || null,
    deviceMemory: navigator.deviceMemory || null,
    userAgent: navigator.userAgent,
  };
  try {
    const samples = await makeSamples(count);
    const initStart = performance.now();
    await pool.ready();
    report.initMs = Math.round(performance.now() - initStart);
    const times = new Array(samples.length);
    let firstText = "";
    let cursor = 0;
    const wallStart = performance.now();
    const takeNext = async () => {
      while (cursor < samples.length) {
        const index = cursor;
        cursor += 1;
        const start = performance.now();
        const text = await pool.recognize(samples[index]);
        times[index] = Math.round(performance.now() - start);
        if (index === 0) firstText = text;
      }
    };
    await Promise.all(Array.from({ length: pool.size }, () => takeNext()));
    const wallMs = performance.now() - wallStart;
    const mean = times.reduce((sum, ms) => sum + ms, 0) / times.length;
    report.timesMs = times;
    report.meanMs = Math.round(mean);
    report.wallMs = Math.round(wallMs);
    report.firstText = firstText.slice(0, 400);
    report.extrapolated1000Ms = Math.round(report.initMs + (wallMs / count) * 1000);
    report.extrapolated1000Minutes = Number((report.extrapolated1000Ms / 60000).toFixed(2));
    output.textContent = JSON.stringify(report, null, 2);
    console.log(`BENCHMARK ${JSON.stringify(report)}`);
    document.body.dataset.done = "true";
  } catch (error) {
    report.error = error && error.message ? error.message : String(error);
    output.textContent = JSON.stringify(report, null, 2);
    console.log(`BENCHMARK ${JSON.stringify(report)}`);
    document.body.dataset.done = "error";
  } finally {
    await pool.terminate();
    button.disabled = false;
  }
}

document.querySelector("#run").addEventListener("click", () => {
  run();
});

if (new URLSearchParams(location.search).get("auto") === "1") {
  run();
}

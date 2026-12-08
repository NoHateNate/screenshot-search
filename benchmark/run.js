// Times OCR indexing the same way the app does, in headless Chrome.
//
//   node benchmark/run.js
//   node benchmark/run.js 8
//   node benchmark/run.js 1 benchmark/recall.html?auto=1
//
// Generates synthetic 1280×720 screenshots in the page, loads the vendored
// English model once, then recognizes the images with the same worker pool as
// the app. Prints a JSON report. One thousand images is the one-time init plus
// the sample's wall-clock time scaled by 1000 / sample count.
// These samples are already 1280px on the long side, so they stay on the
// single pass. A large photo whose first read is thin is tried once at 1600.

import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { cpus, totalmem } from "node:os";
import { extname, join, normalize, sep } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const sampleCount = Number(process.argv[2] || 6);
const pagePath = process.argv[3] || `benchmark/index.html?auto=1&n=${sampleCount}`;
const chromeBin = process.env.CHROME_PATH || "google-chrome";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".wasm": "application/wasm",
  ".gz": "application/octet-stream",
};

function startServer() {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      let rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
      if (rel === "" || rel.endsWith("/")) rel += "index.html";
      const full = normalize(join(root, rel));
      if (!full.startsWith(normalize(root + sep))) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      const body = await readFile(full);
      const type = TYPES[extname(full)] || "application/octet-stream";
      res.writeHead(200, { "content-type": type, "content-length": body.length });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end("Not found");
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function launchChrome(userDataDir) {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      chromeBin,
      [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        `--user-data-dir=${userDataDir}`,
        "--remote-allow-origins=*",
        "--remote-debugging-port=0",
        "about:blank",
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let buffer = "";
    const timer = setTimeout(() => reject(new Error("Chrome did not open a debugging port.")), 20000);
    const onData = (chunk) => {
      buffer += chunk.toString();
      const match = buffer.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (!match) return;
      clearTimeout(timer);
      proc.stderr.off("data", onData);
      resolve({ proc, port: Number(match[1]) });
    };
    proc.stderr.on("data", onData);
    proc.stdout.on("data", onData);
    proc.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}).`));
    });
  });
}

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const listeners = [];
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener("open", () => resolve());
    ws.addEventListener("error", () => reject(new Error("Could not connect to Chrome.")));
  });
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
      return;
    }
    if (message.method) {
      for (const listener of listeners) listener(message);
    }
  });
  return {
    ready,
    async send(method, params = {}) {
      await ready;
      const msgId = id + 1;
      id = msgId;
      ws.send(JSON.stringify({ id: msgId, method, params }));
      return new Promise((resolve, reject) => pending.set(msgId, { resolve, reject }));
    },
    on(listener) {
      listeners.push(listener);
    },
    close() {
      ws.close();
    },
  };
}

async function readBenchmark(port, pageUrl, timeoutMs) {
  const version = await fetch(`http://127.0.0.1:${port}/json/version`).then((res) => res.json());
  const browser = connect(version.webSocketDebuggerUrl);
  await browser.ready;
  const { targetId } = await browser.send("Target.createTarget", { url: pageUrl });
  const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((res) => res.json());
  const page = targets.find((target) => target.id === targetId);
  if (!page) throw new Error("Chrome did not open the benchmark page.");
  const session = connect(page.webSocketDebuggerUrl);
  await session.send("Runtime.enable");
  const report = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Benchmark timed out.")), timeoutMs);
    session.on((message) => {
      if (message.method !== "Runtime.consoleAPICalled") return;
      const text = message.params.args
        .map((arg) => arg.value || arg.description || "")
        .join(" ");
      if (text.startsWith("PROBE ")) console.log(text);
      if (!text.startsWith("BENCHMARK ")) return;
      clearTimeout(timer);
      resolve(JSON.parse(text.slice("BENCHMARK ".length)));
    });
  });
  session.close();
  browser.close();
  return report;
}

const server = await startServer();
const userDataDir = mkdtempSync(join(tmpdir(), "screenshot-search-bench-"));
let chrome;
try {
  const address = server.address();
  const pageUrl = `http://127.0.0.1:${address.port}/${String(pagePath).replace(/^\/+/, "")}`;
  chrome = await launchChrome(userDataDir);
  const report = await readBenchmark(chrome.port, pageUrl, 8 * 60 * 1000);
  const cpu = cpus()[0];
  const measured = {
    ...report,
    hostCpu: cpu ? cpu.model : "unknown",
    hostCores: cpus().length,
    hostMemoryBytes: totalmem(),
  };
  console.log(JSON.stringify(measured, null, 2));
  if (measured.error) process.exitCode = 1;
} finally {
  if (chrome) chrome.proc.kill("SIGKILL");
  server.close();
  try {
    rmSync(userDataDir, { recursive: true, force: true });
  } catch {
    // Chrome can still be releasing the profile directory.
  }
}

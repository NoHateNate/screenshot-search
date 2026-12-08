// Reads the hard synthetic images with the same OCR engine the app uses.
//
//   node benchmark/run.js 1 benchmark/recall.html?auto=1

import { createOcrEngine } from "../ocr.js";
import { rotateQuarter } from "../preprocess.js";

function canvasOf(width, height, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = "middle";
  draw(ctx);
  return canvas;
}

function roundBox(ctx, x, y, width, height, radius, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fill();
}

async function asJpeg(canvas, quality) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  const bitmap = await createImageBitmap(blob);
  const copy = document.createElement("canvas");
  copy.width = bitmap.width;
  copy.height = bitmap.height;
  copy.getContext("2d").drawImage(bitmap, 0, 0);
  if (typeof bitmap.close === "function") bitmap.close();
  return copy;
}

function sidewaysLabel() {
  const upright = canvasOf(1600, 1100, (ctx) => {
    ctx.fillStyle = "#cfc6b8";
    ctx.fillRect(0, 0, 1600, 1100);
    ctx.fillStyle = "#fbf8f2";
    ctx.fillRect(160, 180, 1280, 740);
    ctx.fillStyle = "#211c16";
    ctx.font = "600 64px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("Organic rolled oats", 230, 400);
    ctx.fillText("Net weight 500 g", 230, 520);
    ctx.fillText("Best by June", 230, 640);
  });
  const ctx = upright.getContext("2d", { willReadFrequently: true });
  const image = ctx.getImageData(0, 0, upright.width, upright.height);
  const turned = rotateQuarter(image.data, upright.width, upright.height, 1);
  const canvas = document.createElement("canvas");
  canvas.width = turned.width;
  canvas.height = turned.height;
  canvas.getContext("2d").putImageData(new ImageData(turned.data, turned.width, turned.height), 0, 0);
  return canvas;
}

function found(text, words) {
  const norm = text.toLowerCase();
  const out = {};
  let hit = 0;
  for (const word of words) {
    out[word] = norm.includes(word);
    if (out[word]) hit += 1;
  }
  return { found: out, hit, of: words.length };
}

async function main() {
  const cases = [
    {
      name: "buttons",
      words: ["ok", "retry", "commit", "changes", "notes"],
      image: canvasOf(1280, 720, (ctx) => {
        ctx.fillStyle = "#f7f7f8";
        ctx.fillRect(0, 0, 1280, 720);
        ctx.fillStyle = "#1b1b1b";
        ctx.font = "600 36px sans-serif";
        ctx.fillText("Your notes are ready to save.", 80, 180);
        roundBox(ctx, 80, 360, 160, 72, 12, "#0A84FF");
        roundBox(ctx, 270, 360, 220, 72, 12, "#0A84FF");
        roundBox(ctx, 520, 360, 420, 72, 12, "#1F883D");
        ctx.fillStyle = "#ffffff";
        ctx.font = "700 32px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("OK", 160, 396);
        ctx.fillText("Retry", 380, 396);
        ctx.fillText("Commit changes", 730, 396);
      }),
    },
    {
      name: "chat",
      words: ["tonight", "bluebird", "retry", "upload"],
      image: canvasOf(900, 1400, (ctx) => {
        ctx.fillStyle = "#efeef3";
        ctx.fillRect(0, 0, 900, 1400);
        ctx.fillStyle = "#1c1c1e";
        ctx.font = "500 30px sans-serif";
        ctx.fillText("Are you coming tonight?", 76, 195);
        roundBox(ctx, 250, 340, 600, 120, 22, "#0A84FF");
        ctx.fillStyle = "#ffffff";
        ctx.font = "500 30px sans-serif";
        ctx.fillText("Yes I will bring the bluebird", 278, 400);
        roundBox(ctx, 300, 520, 550, 110, 22, "#1F883D");
        ctx.fillStyle = "#ffffff";
        ctx.fillText("Retry the upload please", 328, 575);
      }),
    },
    {
      name: "sideways",
      words: ["organic", "oats", "weight", "june"],
      image: sidewaysLabel(),
    },
    {
      name: "logo",
      words: ["wahl", "professional"],
      image: await asJpeg(
        canvasOf(2400, 1800, (ctx) => {
          ctx.fillStyle = "#141414";
          ctx.fillRect(0, 0, 2400, 1800);
          ctx.fillStyle = "#2a2a2a";
          ctx.fillRect(360, 280, 1680, 1240);
          ctx.fillStyle = "#f4f4f4";
          ctx.font = "800 140px Impact, Arial Black, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("WAHL", 1200, 860);
          ctx.font = "500 54px sans-serif";
          ctx.fillText("PROFESSIONAL", 1200, 980);
        }),
        0.62,
      ),
    },
    {
      name: "tiny-photo",
      words: ["serial", "xk19", "batch", "june"],
      image: await asJpeg(
        canvasOf(3000, 2000, (ctx) => {
          ctx.fillStyle = "#d9d3c7";
          ctx.fillRect(0, 0, 3000, 2000);
          ctx.fillStyle = "#f7f4ee";
          ctx.fillRect(400, 500, 2200, 900);
          ctx.fillStyle = "#221c16";
          ctx.font = "600 18px sans-serif";
          ctx.textAlign = "left";
          ctx.fillText("Serial number XK19", 520, 780);
          ctx.fillText("Batch code June", 520, 860);
        }),
        0.55,
      ),
    },
  ];

  const engine = createOcrEngine();
  await engine.ready();
  const report = [];
  for (const item of cases) {
    const started = performance.now();
    const result = await engine.recognizeDetailed(item.image);
    const score = found(result.text, item.words);
    report.push({
      name: item.name,
      ms: Math.round(performance.now() - started),
      passes: result.passes,
      rotated: result.rotated,
      color: result.color,
      enlarged: result.enlarged,
      hit: score.hit,
      of: score.of,
      found: score.found,
      text: result.text.replace(/\s+/g, " ").slice(0, 240),
    });
    console.log(`PROBE ${item.name} ${score.hit}/${score.of} passes=${result.passes}`);
  }
  await engine.terminate();
  document.querySelector("#out").textContent = JSON.stringify(report, null, 2);
  console.log(`BENCHMARK ${JSON.stringify({ report })}`);
}

main().catch((error) => {
  console.log(`BENCHMARK ${JSON.stringify({ error: error && error.stack ? error.stack : String(error) })}`);
});

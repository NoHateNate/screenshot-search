// Search extracted screenshot text.
// Every word must match. Case, punctuation, and a few common OCR mix-ups are ignored.

const CONFUSIONS = {
  0: "0o",
  o: "0o",
  1: "1il",
  i: "1il",
  l: "1il",
  5: "5s",
  s: "5s",
  2: "2z",
  z: "2z",
  8: "8b",
  b: "8b",
  6: "6g",
  g: "6g",
};

// Single-character swaps are cheap. Multi-character swaps (rn/m, vv/w) only
// run on longer words so a two-letter query does not match half the index.
const MULTI_MIN = 4;
const SNIPPET_RADIUS = 42;
const PREVIEW_LIMIT = 90;

const preparedCache = new WeakMap();

export function analyze(text) {
  const source = typeof text === "string" ? text : "";
  let norm = "";
  const map = [];
  let started = false;
  let gap = false;

  for (let i = 0; i < source.length; i += 1) {
    const raw = source[i] === "|" ? "i" : source[i];
    const folded = raw.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "");
    let letters = "";
    for (const ch of folded) {
      if ((ch >= "a" && ch <= "z") || (ch >= "0" && ch <= "9")) letters += ch;
    }
    if (!letters) {
      if (started) gap = true;
      continue;
    }
    if (gap) {
      map.push(i);
      norm += " ";
      gap = false;
    }
    for (const ch of letters) {
      map.push(i);
      norm += ch;
    }
    started = true;
  }

  return { source, norm, map };
}

export function queryWords(query) {
  const norm = analyze(query).norm;
  return norm ? norm.split(" ") : [];
}

function fuzzySource(word) {
  const multi = word.length >= MULTI_MIN;
  let out = "";
  for (let i = 0; i < word.length; i += 1) {
    const ch = word[i];
    const next = word[i + 1];
    if (multi && ch === "r" && next === "n") {
      out += "(?:rn|m)";
      i += 1;
      continue;
    }
    if (multi && ch === "m") {
      out += "(?:m|rn)";
      continue;
    }
    if (multi && ch === "v" && next === "v") {
      out += "(?:vv|w)";
      i += 1;
      continue;
    }
    if (multi && ch === "w") {
      out += "(?:w|vv)";
      continue;
    }
    const group = CONFUSIONS[ch];
    out += group ? `[${group}]` : ch;
  }
  return out;
}

function mergeRanges(ranges) {
  if (ranges.length === 0) return [];
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [[sorted[0][0], sorted[0][1]]];
  for (let i = 1; i < sorted.length; i += 1) {
    const last = merged[merged.length - 1];
    const [start, end] = sorted[i];
    if (start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

function rangesFor(prepared, words) {
  const collected = [];
  for (const word of words) {
    const re = new RegExp(fuzzySource(word), "g");
    let found = false;
    for (let match = re.exec(prepared.norm); match; match = re.exec(prepared.norm)) {
      found = true;
      const endNorm = match.index + match[0].length - 1;
      const start = prepared.map[match.index];
      const end = prepared.map[endNorm] + 1;
      if (end > start) collected.push([start, end]);
      if (match[0].length === 0) re.lastIndex += 1;
    }
    if (!found) return null;
  }
  return mergeRanges(collected);
}

export function previewText(text, limit = PREVIEW_LIMIT) {
  const clean = (typeof text === "string" ? text : "").replace(/\s+/g, " ").trim();
  if (clean.length <= limit) return clean;
  return `${clean.slice(0, limit - 1).trimEnd()}…`;
}

function pushSegment(segments, text, match) {
  if (!text) return;
  const prev = segments[segments.length - 1];
  if (prev && prev.match === match) prev.text += text;
  else segments.push({ text, match });
}

function segmentsFrom(source, ranges, windowed) {
  if (!ranges || ranges.length === 0) {
    const preview = previewText(source);
    return preview ? [{ text: preview, match: false }] : [];
  }

  let from = 0;
  let to = source.length;
  if (windowed) {
    const anchor = ranges[0][0];
    const anchorEnd = ranges[0][1];
    from = Math.max(0, anchor - SNIPPET_RADIUS);
    to = Math.min(source.length, Math.max(anchor + SNIPPET_RADIUS, anchorEnd));
  }

  const segments = [];
  if (from > 0) pushSegment(segments, "…", false);
  let cursor = from;
  for (const [start, end] of ranges) {
    const lo = Math.max(start, from);
    const hi = Math.min(end, to);
    if (hi <= from || lo >= to) continue;
    if (lo > cursor) pushSegment(segments, source.slice(cursor, lo), false);
    if (hi > lo) pushSegment(segments, source.slice(lo, hi), true);
    cursor = Math.max(cursor, hi);
  }
  if (cursor < to) pushSegment(segments, source.slice(cursor, to), false);
  if (to < source.length) pushSegment(segments, "…", false);
  return segments;
}

function preparedFor(item) {
  let cached = preparedCache.get(item);
  if (!cached) {
    cached = {
      text: analyze(item.text || ""),
      name: analyze(item.name || ""),
    };
    preparedCache.set(item, cached);
  }
  return cached;
}

// items are { name, text, ... }. An empty query returns every item.
// matchedBy is "all", "text", or "name". segments are { text, match }.
export function searchScreenshots(items, query) {
  const words = queryWords(query);
  const results = [];
  for (const item of items) {
    if (words.length === 0) {
      results.push({
        item,
        segments: item.error ? [] : segmentsFrom(item.text || "", null, false),
        matchedBy: "all",
      });
      continue;
    }
    const prepared = preparedFor(item);
    const textRanges = rangesFor(prepared.text, words);
    if (textRanges) {
      results.push({
        item,
        segments: segmentsFrom(prepared.text.source, textRanges, true),
        matchedBy: "text",
      });
      continue;
    }
    const nameRanges = rangesFor(prepared.name, words);
    if (nameRanges) {
      results.push({
        item,
        segments: segmentsFrom(prepared.name.source, nameRanges, true),
        matchedBy: "name",
      });
    }
  }
  return results;
}

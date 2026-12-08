import assert from "node:assert/strict";
import test from "node:test";
import { previewText, queryWords, searchScreenshots } from "./search.js";

function hit(text, query, name = "shot.png") {
  return searchScreenshots([{ name, text }], query)[0];
}

function marked(result) {
  return (result?.segments || [])
    .filter((segment) => segment.match)
    .map((segment) => segment.text)
    .join("");
}

test("an empty query returns every screenshot", () => {
  const results = searchScreenshots(
    [
      { name: "a.png", text: "Alpha" },
      { name: "b.png", text: "Beta", error: "unreadable" },
    ],
    "   ",
  );
  assert.equal(results.length, 2);
  assert.equal(results[0].matchedBy, "all");
  assert.equal(results[0].segments[0].text, "Alpha");
  assert.deepEqual(results[1].segments, []);
});

test("matching is case-insensitive and ignores punctuation and extra spaces", () => {
  const result = hit("Hello,   world!", "  HELLO   world ");
  assert.ok(result);
  assert.equal(result.matchedBy, "text");
  assert.equal(marked(result).toLowerCase(), "helloworld");
});

test("every word has to match, in any order", () => {
  assert.ok(hit("The world says hello", "hello world"));
  assert.equal(hit("hello there", "hello world"), undefined);
});

test("a word matches inside a longer word", () => {
  assert.ok(hit("category: photos", "cat"));
});

test("accents fold so cafe matches café", () => {
  const result = hit("Café menu", "cafe");
  assert.ok(result);
  assert.match(marked(result).toLowerCase(), /caf/);
});

test("0 and O are treated as the same character", () => {
  assert.ok(hit("NOTE O", "note 0"));
  assert.ok(hit("code 0", "code O"));
});

test("1, l, I, and a pipe are treated as the same character", () => {
  assert.ok(hit("bi11 due", "bill"));
  assert.ok(hit("hel|o there", "hello"));
  assert.ok(hit("Item 1", "item l"));
});

test("5 and S are treated as the same character", () => {
  assert.ok(hit("pa55word reset", "password"));
});

test("rn and m are interchangeable on longer words", () => {
  assert.ok(hit("The modem blinked", "modern"));
  assert.ok(hit("modern furniture", "modem"));
});

test("short queries do not use the rn/m swap", () => {
  assert.equal(hit("rnorn", "mom"), undefined);
  assert.equal(queryWords("mom").length, 1);
});

test("a query made only of punctuation matches everything", () => {
  const results = searchScreenshots([{ name: "a.png", text: "hello" }], "...");
  assert.equal(results.length, 1);
  assert.equal(results[0].matchedBy, "all");
});

test("punctuation is not compiled as a regular expression", () => {
  // [a-z]+ would match "hello" if the query were a regex. The brackets are ignored,
  // so this is a search for the words "a" and "z".
  assert.equal(hit("hello", "[a-z]+"), undefined);
  assert.ok(hit("zebra", "a z"));
});

test("the file name matches when the text does not", () => {
  const result = hit("no words here", "invoice", "photos/invoice.png");
  assert.equal(result.matchedBy, "name");
  assert.match(marked(result).toLowerCase(), /invoice/);
});

test("highlights keep the original characters and add a snippet window", () => {
  const text = `${"a".repeat(80)} Hello there ${"b".repeat(80)}`;
  const result = hit(text, "hello");
  assert.equal(marked(result), "Hello");
  const flat = result.segments.map((segment) => segment.text).join("");
  assert.ok(flat.startsWith("…"));
  assert.ok(flat.endsWith("…"));
  assert.match(flat, /Hello/);
});

test("nearby words are both highlighted", () => {
  const result = hit("alpha and beta", "beta alpha");
  const words = result.segments.filter((segment) => segment.match).map((segment) => segment.text);
  assert.deepEqual(words.sort(), ["alpha", "beta"]);
});

test("a screenshot with no text can still be found by name", () => {
  const result = hit("", "shot", "shot.png");
  assert.equal(result.matchedBy, "name");
});

test("preview text collapses whitespace and truncates", () => {
  assert.equal(previewText("  hello \n world  "), "hello world");
  const long = previewText("word ".repeat(40));
  assert.ok(long.endsWith("…"));
  assert.ok(long.length <= 90);
});

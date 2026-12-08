# Screenshot search

Search a folder of screenshots by the words inside the images. Runs entirely in your browser. No account, no tracking, and no build step.

Privacy: runs 100% in your browser. No account, no tracking, and your data never leaves your device. Anything saved is stored only in this browser.

## Live demo

https://nohatenate.github.io/screenshot-search/

<!-- Demo GIF: docs/demo.gif. Replace that file to update this preview. -->

![Demo of indexing synthetic screenshots and searching them](docs/demo.gif)

![Desktop view after indexing six synthetic screenshots](docs/search-desktop.png)

![Mobile view of a search for the word invoice](docs/search-mobile.png)

## What it does

- Choose a folder of screenshots, or add images, or drop them on the page.
- Reads the English text with Tesseract in a Web Worker, so the page stays usable.
- Shows progress as a count of images done, an estimate of the time left, and a cancel button.
- Saves the text and a small thumbnail in this browser. A later visit OCRs only files that are new or changed.
- Search is instant as you type. Every word has to match, case does not matter, and a few common OCR mix-ups are ignored.
- Results are a thumbnail grid. The matching words are highlighted. Click a result to open the full image from this session.

`samples/` has a few generated images of text, for trying the page. They are not real screenshots.

## How it works

The folder button uses the File System Access API (`showDirectoryPicker`) and walks subfolders for png, jpg, jpeg, and webp files. Other browsers get a multi-file picker and drag-and-drop, including a dropped folder where the browser allows it.

OCR uses vendored [tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0, English, in its Web Worker. On a machine with at least four cores the page uses two workers. Images are scaled so the long side is at most 1280 pixels before they are read. The language data is the fast English model, which is quicker and less accurate than Tesseract's best model.

The index lives in IndexedDB. A file is treated as unchanged when its path (the name, including folders), size, and last modified time all match the saved row. The original image is not stored. In Chrome and Edge the file handle can be saved, so a later visit can open the full image again after you allow it. Otherwise, opening a result after a reload shows the thumbnail.

A service worker caches the app shell, including the OCR files, under the name `screenshot-search-v1`. After the first visit the page opens offline. Bump that name in `sw.js` if those files change.

## Browser support

Choosing a whole folder needs Chrome or Edge. The page says so. Every other current browser can add files or drop them.

The page needs JavaScript. Open it from a web server. A `file://` URL blocks the module script.

## Limits

- One index holds about 2,000 images. Extra files are left out, and the page says so.
- A single image over 40 MB is skipped.
- OCR is English only.
- The fast model misreads some text. Search treats `0`/`O`, `1`/`l`/`I`, `5`/`S`, and `rn`/`m` (on longer words) as the same, which does not fix every mistake. Light text on a dark background is easier to miss.
- Files you delete from disk stay in the index until you press Clear index. Clear index does not delete the files.
- Nothing is synced to another browser or another device.

## Run locally

From this directory:

```bash
python3 -m http.server 8080
```

Open http://localhost:8080

## Tests

```bash
node --test
```

The tests cover search, the OCR-tolerant matching, highlighting, and which files are new or changed.

## Benchmark

`benchmark/index.html` generates synthetic 1280×720 screenshots and times the same OCR path the app uses. From the repo root, with Chrome installed:

```bash
node benchmark/run.js
node benchmark/run.js 8
```

The printed report includes the one-time model load, the wall-clock time for the sample, and an extrapolation to 1,000 images: load once, then scale the sample's wall-clock time by `1000 / sample count`. Screenshots larger than 1280 pixels on the long side are scaled to that before OCR, so a 16:9 screenshot costs about the same as these samples.

Measured on 8 December 2026 with 8 images, 2 workers, Headless Chrome 157:

| | |
| --- | --- |
| Machine | Intel Xeon virtual CPU, 4 cores, 16 GB RAM, Linux. A cloud VM, not a laptop. |
| Model load | 310 ms |
| Wall clock for 8 images | 689 ms |
| Mean time per image | 164 ms |
| Extrapolated 1,000 images | 86.4 seconds (1.4 minutes) |

That is under the 15 minute line on this machine, with room to spare. A slower laptop was not measured. The same run read the body text of the first sample correctly.

## Dependencies

No package is installed to run or test the app. Tests use Node's built-in test runner. The OCR files under `vendor/` are the only third-party code, and they are loaded from this repo, not from a CDN.

| Piece | Version | License |
| --- | --- | --- |
| tesseract.js | 7.0.0 | Apache-2.0 |
| tesseract.js-core (three LSTM builds) | 7.0.0 | Apache-2.0 |
| English traineddata, Tesseract tessdata_fast | 4.0.0 fast | Apache-2.0 |

Bundled inside the tesseract.js 7.0.0 browser build:

| Package | Version | License |
| --- | --- | --- |
| bmp-js | 0.1.0 | MIT |
| idb-keyval | 6.3.0 | Apache-2.0 |
| is-url | 1.2.4 | MIT |
| regenerator-runtime | 0.13.11 | MIT |
| wasm-feature-detect | 1.10.1 | Apache-2.0 |
| zlib.js | 0.3.1 | MIT |
| buffer polyfill | as shipped in that build | MIT |
| ieee754 | as shipped in that build | BSD-3-Clause |

The vendored OCR files are about 13.2 MB together (13,860,523 bytes for the scripts, core builds, and language data). With the license texts, `vendor/` is 13,896,817 bytes. See [vendor/README.md](vendor/README.md).

## License

MIT. See [LICENSE](LICENSE).

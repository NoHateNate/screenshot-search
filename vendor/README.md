# Vendored OCR files

The app loads these files from this folder. It does not fetch them from a CDN at runtime.

| Piece | Version | License |
| --- | --- | --- |
| tesseract.js (`tesseract.esm.min.js`, `worker.min.js`) | 7.0.0 | Apache-2.0 |
| tesseract.js-core, LSTM builds only | 7.0.0 | Apache-2.0 |
| English, Spanish, French, Portuguese, and German traineddata, Tesseract `tessdata_fast` | 4.0.0 fast | Apache-2.0 |

The core files are the three LSTM builds. tesseract.js picks one based on the browser's WebAssembly SIMD support:

- `core/tesseract-core-relaxedsimd-lstm.wasm.js`
- `core/tesseract-core-simd-lstm.wasm.js`
- `core/tesseract-core-lstm.wasm.js`

The language files are the official Tesseract `tessdata_fast` models from the 4.0.0 tag, [tesseract-ocr/tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast/tree/4.0.0). They are LSTM integer models and work with the bundled tesseract.js 7.0.0 core (`oem` 1). The gzip bytes in this folder decompress to those exact files. `tessdata/LICENSE` is the Apache-2.0 text that covers them.

tesseract.js 7, when no `langPath` is set, downloads the larger `4.0.0_best_int` models. This app vendors the smaller fast models instead, including the English file it already shipped, and points `langPath` at this folder. The page does not request a CDN. English is loaded with the app shell. Spanish, French, Portuguese, and German are fetched only after the user turns them on.

| File | Gzip bytes | Uncompressed bytes |
| --- | ---: | ---: |
| `eng.traineddata.gz` | 1,984,273 | 4,113,088 |
| `spa.traineddata.gz` | 1,137,561 | 2,294,433 |
| `fra.traineddata.gz` | 609,363 | 1,130,365 |
| `por.traineddata.gz` | 1,009,185 | 1,982,756 |
| `deu.traineddata.gz` | 854,318 | 1,525,436 |

The four added files are 3,610,427 gzip bytes together. The fast model is smaller and quicker than the "best" model. It makes more mistakes. Search tolerates a few common ones.

Copies of the upstream license texts are next to the files they cover.

## Code bundled inside the tesseract.js 7.0.0 browser build

These are not installed separately. They are already inside the two tesseract.js files.

| Package | Version | License |
| --- | --- | --- |
| bmp-js | 0.1.0 | MIT |
| idb-keyval | 6.3.0 | Apache-2.0 |
| is-url | 1.2.4 | MIT |
| regenerator-runtime | 0.13.11 | MIT |
| wasm-feature-detect | 1.10.1 | Apache-2.0 |
| zlib.js (`zlibjs`) | 0.3.1 | MIT |
| buffer (browser polyfill) | as shipped in the build | MIT |
| ieee754 | as shipped in the build | BSD-3-Clause |

`node-fetch` and `opencollective-postinstall` are dependencies of the npm package and are not part of this browser build.

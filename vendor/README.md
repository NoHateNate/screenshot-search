# Vendored OCR files

The app loads these files from this folder. It does not fetch them from a CDN at runtime.

| Piece | Version | License |
| --- | --- | --- |
| tesseract.js (`tesseract.esm.min.js`, `worker.min.js`) | 7.0.0 | Apache-2.0 |
| tesseract.js-core, LSTM builds only | 7.0.0 | Apache-2.0 |
| English traineddata, Tesseract `tessdata_fast` | 4.0.0 fast | Apache-2.0 |

The core files are the three LSTM builds. tesseract.js picks one based on the browser's WebAssembly SIMD support:

- `core/tesseract-core-relaxedsimd-lstm.wasm.js`
- `core/tesseract-core-simd-lstm.wasm.js`
- `core/tesseract-core-lstm.wasm.js`

`tessdata/eng.traineddata.gz` is the fast English model from `https://tessdata.projectnaptha.com/4.0.0_fast/eng.traineddata.gz`. The fast model is smaller and quicker than the default "best" model. It makes more mistakes. Search tolerates a few common ones.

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

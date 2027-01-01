# Screenshot search

Search a folder of screenshots by the words inside the images. Runs entirely in your browser. No account, no tracking, and no build step.

Privacy: runs 100% in your browser. No account, no tracking, and your data never leaves your device. Anything saved is stored only in this browser.

## Live demo

https://nohatenate.github.io/screenshot-search/

<!-- Demo GIF: docs/demo.gif. Replace that file to update this preview. -->

![Demo of indexing synthetic screenshots and searching them](docs/demo.gif)

![Desktop view after indexing six synthetic screenshots](docs/search-desktop.png)

![Mobile view of a search for the word invoice](docs/search-mobile.png)

## Download

Use it in the browser, or get it as an app. All three are free. Nothing is uploaded and there is no tracking.

- **Computer:** open the [live demo](https://nohatenate.github.io/screenshot-search/) in Chrome or Edge and press Install app. It opens in its own window and works offline. Other browsers show where to find the install option in their menu.
- **Android:** download `screenshot-search.apk` from the [latest release](https://github.com/NoHateNate/screenshot-search/releases/latest) and open it. Android shows an unknown app warning, because the app is not from the Play Store. You have to allow installs from your browser or file manager once.
- **Firefox:** install the add-on from [Firefox Add-ons](https://addons.mozilla.org/addon/screenshot-search/).

The Android app is the same page bundled in a Capacitor wrapper. It runs offline too. The extension is built from the [screenshot-search-extension](https://github.com/NoHateNate/screenshot-search-extension) repo.

## What it does

- Choose a folder of screenshots, including subfolders, or add images, or drop them on the page. Chrome and Edge remember the folder. Firefox and Safari ask for it again.
- Rescan indexes only pictures that are new or changed. A picture already indexed is skipped when its relative path, size, and last modified time match.
- Install the page as a desktop app. The Install app button uses the browser's install prompt when one is offered. Otherwise it explains where the browser keeps its install option. The button hides once the app is installed.
- Reads text with Tesseract in a Web Worker, so the page stays usable. English is on by default. Spanish, French, Portuguese, and German load only if you turn them on.
- Shows progress as a count of images done, an estimate of the time left, and a cancel button.
- Saves the text and a small thumbnail in this browser. A later visit OCRs only files that are new, changed, or were read by an older version of the reader.
- Search is instant as you type. Every word has to match. Case and accents do not matter, including text already saved in this browser, so cafe finds café, manana finds mañana, and strasse finds Straße. A few common OCR mix-ups are ignored. A word of 4 or more letters can also be off by one inserted, deleted, or replaced character, or by two neighboring letters swapped (two of those changes, once the word has 8 letters). Exact matches are listed first. A close match is labeled.
- Results are a thumbnail grid. The matching words are highlighted. Click a result to open the full image from this session.

`samples/` has a few generated images of text, for trying the page. They are not real screenshots.

## How it works

The folder button uses the File System Access API (`showDirectoryPicker`) in Chrome and Edge. It walks subfolders for png, jpg, jpeg, and webp files, skipping hidden files and hidden subfolders. The directory handle is saved in IndexedDB, so Rescan can open that same folder after a restart. If the permission expired, Rescan asks again. Firefox, Safari, and other browsers use a folder input (`webkitdirectory`) instead. Picking the same folder again skips pictures that are already indexed. The match is the relative path, the size, and lastModified. Add files and drag-and-drop stay available, including a dropped folder where the browser allows it.

While a large folder is read, the page shows a count such as Reading 37 of 412, and Cancel stays usable. The original image is still not stored. Only a small thumbnail and the text are saved.

The page can be installed as a desktop app. The manifest uses standalone display, with 192 and 512 icons, and the service worker handles fetches. Install app calls `beforeinstallprompt` when the browser offers it. When that event is not available, the button says how to install from the address bar or menu of Chrome, Edge, or Safari, and points Firefox users to the add-on. The button is hidden when the app is already open in its own window (`display-mode: standalone`). The manifest also has shortcuts for Add folder and Search.

OCR uses vendored [tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0 in its Web Worker. On a machine with at least four cores the page uses two workers. Images are scaled so the long side is at most 1280 pixels before they are read. The language data is the fast model (`tessdata_fast` 4.0.0), which is quicker and less accurate than Tesseract's best model. English is the default. The language checkboxes are stored in `localStorage` under `screenshot-search-ocr-languages` (a JSON array of codes, such as `["eng","spa"]`). Checked languages are combined for OCR, for example `eng+spa`. The page does not download Spanish, French, Portuguese, or German until you turn one on. An index already saved in this browser stays searchable. Choosing the folder again re-reads a file when its language set changed. A row with no saved language was read as English.

A normal screenshot is read once. Another read is added only when the first one looks thin, or when the picture has a real patch of light text on a saturated color (a blue or green button, a chat bubble):

- Light glyphs inside that colored region are turned into black text on white and read on their own. A plain inverted copy of the whole image was tried and did not recover the button labels. A blue link on a white page is not large enough to start this pass.
- If the first read is almost empty or the confidence is low, the same image is tried at 90° and 270°. The fuller read is kept. This is for photos stored sideways with no EXIF orientation tag. A short line that was already read confidently, such as a logo, is not rotated.
- A photo whose long side is at least 2000 pixels, and whose 1280-pixel read is still thin, is tried once at 1600 pixels. 1920 was slower on the sample below and missed a character that 1600 got, so the cap stays at 1600.

The index lives in IndexedDB. A file is treated as unchanged when its path (the name, including folders), size, last modified time, and reader version all match the saved row. Rows from the previous reader stay searchable. The page asks you to choose the folder again so those files can be read with the current reader. The original image is not stored. In Chrome and Edge the file handle can be saved, so a later visit can open the full image again after you allow it. Otherwise, opening a result after a reload shows the thumbnail.

A service worker caches the app shell, including the English OCR files, under the name `screenshot-search-v10`. Spanish, French, Portuguese, and German are not in that precache. After one of those files is downloaded, the same service worker keeps it, so a later visit can still read that language offline. Bump that name in `sw.js` if the precache list or a cached file changes.

## Browser support

Choosing a folder works in current browsers. Chrome and Edge can remember it and rescan it after a restart. Firefox and Safari ask you to pick the folder again, and still skip pictures that are already indexed. Installing as a desktop app is available in Chrome and Edge, and Safari can add it to the Dock. Every browser can add files or drop images.

The page needs JavaScript. Open it from a web server. A `file://` URL blocks the module script.

## Limits

- One index holds about 2,000 images. Extra files are left out, and the page says so.
- A single image over 40 MB is skipped.
- English is read unless you turn on Spanish, French, Portuguese, or German. Those files stay in this repo and download the first time you index with them on. An index already in this browser keeps working. Choose the same folder again to re-read it in the new languages.
- The fast model misreads some text. Search treats `0`/`O`, `1`/`l`/`I`, `5`/`S`, `2`/`Z`, `8`/`B`, `6`/`G`, and `rn`/`m` (on longer words) as the same, and those substitutions do not use up the edit budget. Two neighboring letters swapped count as one change. A close match is a whole word, so a 4-letter query can hit a lot of near words. Exact matches still match inside a longer word.
- White text on a saturated blue or green region is read in a second pass when that region is big enough to be a letter, not just a link. Light text on a dark neutral bar can still be missed. The sample header "Lantern notes" is an example.
- An index made before this reader still searches. Choose the same folder again to re-read the files. The page says so.
- Files you delete from disk stay in the index until you press Clear index. Rescan adds and updates pictures. It does not remove rows for files that left the folder. Clear index does not delete the files, and it keeps the remembered folder so Rescan can read it again.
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

The tests cover search, accent folding, close matches, the OCR-tolerant matching, highlighting, which languages are saved, the image steps that do not need a browser (the light-on-color mask and rotation), which files are new or changed, folder reading and rescan, and the install button.

## Benchmark

`benchmark/index.html` generates synthetic 1280×720 screenshots and times the same OCR path the app uses. From the repo root, with Chrome installed:

```bash
node benchmark/run.js
node benchmark/run.js 8
```

The printed report includes the one-time model load, the wall-clock time for the sample, and an extrapolation to 1,000 images: load once, then scale the sample's wall-clock time by `1000 / sample count`. These samples are already 1280 pixels on the long side, and they have no saturated color region, so they stay on the single pass.

`benchmark/recall.html` runs the hard cases (colored buttons, a chat screenshot, a sideways photo with no EXIF tag, a dark logo, and a large photo with small type) through the same engine and prints which words came back.

```bash
node benchmark/run.js 1 benchmark/recall.html?auto=1
```

Measured on 8 December 2026, Headless Chrome 157, on an Intel Xeon virtual CPU with 4 cores and 16 GB RAM. This is a cloud VM, not a laptop. A slower laptop was not measured.

Ordinary 1280×720 screenshots, 8 images, 2 workers. The before run is the previous reader on this same machine. The after run is the current one. Both are a single OCR pass per image. The mean moved down, which is run-to-run noise, not a faster algorithm.

| | Before | After |
| --- | --- | --- |
| Model load | 262 ms | 189 ms |
| Wall clock for 8 images | 664 ms | 575 ms |
| Mean time per image | 156 ms | 137 ms |
| Extrapolated 1,000 images | 83 seconds (1.4 minutes) | 72 seconds (1.2 minutes) |

That is under the 15 minute line on this machine, with room to spare. The first sample's body text was read. Its light-on-dark header, "Lantern notes", was not.

The hard set is one image at a time, so the times below are not split across two workers. "Before" is the single 1280-pixel pass. "After" is the current engine, which adds a pass only when it decides the image needs one.

| Image | Before | After |
| --- | --- | --- |
| Blue and green buttons (`OK`, `Retry`, `Commit changes`) plus the line "Your notes are ready" | 80–99 ms. Notes and ready only. The button labels were missed. | 235 ms, 2 passes. All five words, including the button labels. |
| Chat bubbles, white text on blue and green (`bluebird`, `retry`, `upload`) plus "coming tonight" | 147 ms, 1 pass. All four words on a similar image. | 192 ms, 2 passes. All four words. |
| Sideways photo, no EXIF tag (`organic`, `oats`, `weight`, `june`) | 128 ms. No text. | 255 ms, 2 passes, kept the 270° read. All four words. |
| Dark logo photo (`WAHL`, `professional`) | 132 ms. Both words. | 108 ms, 1 pass. Both words. A confident short read is not rotated or enlarged. |
| 3000×2000 photo, 18px type (`serial`, `XK19`, `batch`, `june`) | 80 ms at 1280. Garbled ("Set umber…"). None of the four words. | 193 ms, second pass at 1600. All four words. A 1920px trial was slower and read `XK19` as `X19`, so the cap is 1600. |

Searching `wahl` still finds a row whose text says `WAAL`, and `bluuebird` finds `bluebird`, because those are close matches. They sort below an exact hit. A search of 2,000 short screenshots for one of those typos stayed under half a second in `node --test` on this machine.

English compared with English plus Spanish, measured on 9 December 2026 on that same machine. Six synthetic 1280×720 screenshots, 2 workers, two runs back to back. The benchmark page was opened as `benchmark/index.html?auto=1&n=6` and then with `&lang=eng,spa`. Per-image time is how long each `recognize` call took. The samples have no saturated color, so each image stays on one pass.

| | Run | English | English + Spanish |
| --- | --- | --- | --- |
| Model load | 1 | 198 ms | 250 ms |
| Model load | 2 | 197 ms | 261 ms |
| Mean time per image | 1 | 147 ms | 144 ms |
| Mean time per image | 2 | 154 ms | 152 ms |
| Wall clock for 6 images | 1 | 471 ms | 434 ms |
| Wall clock for 6 images | 2 | 497 ms | 484 ms |

Individual images took from about 100 ms to about 215 ms in every run. The per-image means for the two language sets sit inside that spread, so these runs did not show a slower read when Spanish was added. Loading both models took about 60 ms longer. The body of the first sample was read either way. The light-on-dark header, "Lantern notes", was missed, as before.

## Android app

`android-app/` wraps the page in an Android app with [Capacitor](https://capacitorjs.com/) (MIT). The `Android APK` workflow copies the web files into `android-app/www`, generates the Android project, builds it with Gradle, and signs it with a keystore stored in the repo's Actions secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`). The certificate name is `CN=NoHateNate`, and the package id is `io.github.nohatenate.screenshotsearch`. The generated project, the keystore, and the APK are never committed.

- Run it by hand from the Actions tab (Android APK, Run workflow). The APK is the `screenshot-search-apk` artifact.
- Push a tag such as `v1.0.0` and the workflow also attaches `screenshot-search.apk` to a draft release for that tag. Publishing the draft is a manual step.
- To build locally you need Node 24, Java 21, and the Android SDK: run `android-app/prepare.sh`, then `./gradlew assembleRelease` in `android-app/android`, then sign the APK with `apksigner`.

Keep the signing key. An update only installs over an older copy when it is signed with the same key.

## Dependencies

No package is installed to run or test the web app. The Android wrapper in `android-app/` installs the Capacitor packages (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, all MIT) only when the APK is built. Tests use Node's built-in test runner. The OCR files under `vendor/` are the only third-party code, and they are loaded from this repo, not from a CDN. The recall work did not add a dependency.

| Piece | Version | License |
| --- | --- | --- |
| tesseract.js | 7.0.0 | Apache-2.0 |
| tesseract.js-core (three LSTM builds) | 7.0.0 | Apache-2.0 |
| English, Spanish, French, Portuguese, and German traineddata, Tesseract tessdata_fast | 4.0.0 fast | Apache-2.0 |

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

The vendored OCR files are about 16.7 MB together (17,470,950 bytes for the scripts, core builds, and language data). With the license texts, `vendor/` is 17,507,244 bytes. The language files, gzip bytes:

| File | Bytes |
| --- | ---: |
| `eng.traineddata.gz` | 1,984,273 |
| `spa.traineddata.gz` | 1,137,561 |
| `fra.traineddata.gz` | 609,363 |
| `por.traineddata.gz` | 1,009,185 |
| `deu.traineddata.gz` | 854,318 |

Spanish, French, Portuguese, and German add 3,610,427 bytes. See [vendor/README.md](vendor/README.md) for the license and the uncompressed sizes.

## Theme

`theme.css` is the shared look for these small tools. Copy `theme.css`, `theme.js`, and the `fonts/` folder into another repo and link the stylesheet and script from the page. Keep each tool's layout in its own stylesheet. `theme.css` has no screenshot-search rules, so the same file can be dropped in unchanged.

The theme follows `prefers-color-scheme`. Dark is the Freefall glow look: a grainy band of magenta, orange, and gold at the top of a near-black page. Light is a warm cream variant. A button with `data-theme-toggle` switches light and dark and stores the choice in `localStorage` under the key `theme`. On one GitHub Pages site the tools share that key, so the choice carries from one tool to the next. With no saved choice, the page follows the system.

Tokens, set on `:root` and overridden for dark:

- Color: `--color-bg`, `--color-surface`, `--color-ink`, `--color-muted`, `--color-line`, `--color-accent`, `--color-accent-hover`, `--color-on-accent`, `--color-accent-soft`, `--color-danger`, `--color-danger-soft`, `--color-badge-bg`, `--color-badge-ink`, `--color-focus`, `--color-overlay`
- Space: `--space-1` through `--space-8`
- Radius: `--radius-sm`, `--radius-md`, `--radius-lg`, `--radius-xl`, `--radius-pill`
- Shadow: `--shadow-sm`, `--shadow-md`, `--shadow-lg`
- Type: `--font-sans`, `--text-xs` through `--text-3xl`, `--leading-tight`, `--leading-snug`, `--leading-body`, `--weight-regular`, `--weight-medium`, `--weight-semibold`

Inter is a Latin subset of Inter 4.1, self-hosted as `fonts/inter-latin.woff2` with `font-display: swap` and a system-font fallback. The SIL Open Font License is in [fonts/OFL.txt](fonts/OFL.txt). The upstream license does not reserve the font name.

## Support

If this saves you time, you can [sponsor NoHateNate on GitHub](https://github.com/sponsors/NoHateNate).

## License

MIT. See [LICENSE](LICENSE).

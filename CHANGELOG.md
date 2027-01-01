# Changelog

## Unreleased

- The dark theme uses the Freefall glow: a grainy magenta, orange, and gold band at the top of a near-black page. Light theme is a warm cream variant. Icons, the share image, and the README pictures match that look.
- Cancel stops indexing and returns the page to a usable state. It no longer stays on Stopping….
- Turning on a language that is not on this device does not hang. The page says that language has to be downloaded once while you are online, and indexing continues with the languages that are available.
- A close match can be two neighboring letters swapped. That counts as one change. strasse still finds Straße.
- The dark theme is near-black, with a purple glow at the top of the page that fades out as you scroll. Light theme is unchanged.
- The Firefox download link on the page and in the README points at the live listing, https://addons.mozilla.org/addon/screenshot-search/.
- A Download section on the page and in the README offers three options: install on a computer, an Android APK, and the Firefox add-on. The install fallback now covers Chrome, Edge, Safari, and Firefox.
- An `Android APK` workflow builds a signed APK from the page with Capacitor. It runs by hand, on a version tag, or on a pull request that touches the Android files. A new `Tests` workflow runs the unit tests on every pull request.
- Choose a whole folder in every current browser. Chrome and Edge remember it for Rescan, including after a restart. Firefox and Safari ask for the folder again, and pictures already indexed are skipped. A large folder shows a count such as Reading 37 of 412.
- Install the page as a desktop app. Install app uses the browser install prompt, or shows how to install from Edge. The button hides when the app is already installed. Shortcuts open Add folder and Search.
- OCR can also read Spanish, French, Portuguese, and German. English stays on until you change it. The other language files download from this site only after you turn them on, and the service worker keeps a file once it has been fetched. Search ignores accents, so cafe finds café and strasse finds Straße.
- Search folds case when comparing, for an exact word and for a close match. An index already saved in the browser still matches, and the highlight keeps the original letters.
- A shared `theme.css` sets the color, type, and controls. Light and dark follow the system, and a toggle remembers the choice. Inter is self-hosted. The page opens with a short landing section, then the search.
- A second OCR pass reads light text on a saturated blue or green region, when that region is large enough to be a letter. A sideways photo with no EXIF tag is tried at 90° and 270°, and the fuller read is kept. A large photo whose first read is thin is tried once at 1600 pixels.
- Search allows one edit on a word of 4 or more letters, and two edits on a word of 8 or more. Exact matches are listed first. A close match is labeled.
- An index from the previous reader still searches. Choosing the folder again re-reads those files. The page says so.

## v1.0.0

Search a folder of screenshots by the text inside them. The page runs in the browser, with no account and no build step.

- Choose a folder in Chrome or Edge, or add files and drop images in any browser.
- English OCR in a Web Worker, with a progress bar, a time estimate, and cancel.
- An index of about 2,000 images, saved in this browser, refreshed only when a file's name, size, or last modified time changes.
- Search as you type. Results are a thumbnail grid with the matching words highlighted.
- Light and dark color schemes, a layout for phones and desktops, and an offline app shell after the first visit.

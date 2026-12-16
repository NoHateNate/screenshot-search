# DRAFT — do not post without approval

This is a draft Show HN post. It will not be posted unless the owner approves it.

## Title

Show HN: Screenshot Search – search the text in your screenshots, in the browser

## Body

I made a static page that OCRs a folder of screenshots locally and lets me search them.

Nothing is uploaded. There is no account and no analytics. The text and a small thumbnail stay in IndexedDB in this browser. OCR is Tesseract.js (the fast model) running in a Web Worker. English is the default. Spanish, French, Portuguese, and German can be turned on. The library and the language files are stored in the repo, so the page does not call a CDN.

A few limits, from using it:

- One index holds about 2,000 images. Files over 40 MB are skipped.
- English is on unless you add Spanish, French, Portuguese, or German. The fast model misreads some words. Search ignores accents and a few common mix-ups (0/O, 1/l/I, 5/S, and rn/m on longer words) and still misses others.
- Choosing a folder works in current browsers. Chrome and Edge remember it and can rescan after a restart. Firefox and Safari ask for the folder again, and pictures already indexed are skipped. Every browser can add files or drop images.
- The original images are not kept. A result opens the full image during the session. After a reload, Chrome and Edge can reopen it from a saved file handle; otherwise you get the thumbnail.
- Files removed from disk stay in the index until you clear it.

On a 4-core Intel Xeon cloud VM (not a laptop), Headless Chrome indexed 8 synthetic 1280×720 screenshots in 689 ms after a 310 ms model load. Scaled up, 1,000 images would be about 1.4 minutes on that machine. A slower laptop was not measured. The target I cared about was 15 minutes.

The page is set up for GitHub Pages from the repository root:

https://nohatenate.github.io/screenshot-search/

Source: https://github.com/NoHateNate/screenshot-search

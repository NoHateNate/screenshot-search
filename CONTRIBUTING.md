# Contributing

Thanks for helping improve screenshot search. The app is vanilla HTML, CSS, and JavaScript with no build step. The only third-party code is the vendored OCR library under `vendor/`.

## Run locally

From the repository root:

```bash
python3 -m http.server 8080
```

Open http://localhost:8080. Browsers block the module script on `file://` URLs, so use a local server.

## Tests

```bash
node --test
```

## Pull requests

- Keep changes small and focused on one thing.
- Run `node --test` before opening a pull request.
- Say what changed and how you tested it.
- Leave unrelated code alone. Do not add frameworks, build tools, paid services, or a CDN.
- If you change the list of files in `sw.js`, bump the cache name so the next visit replaces the old cache.
- Do not add personal names, email addresses, locations, or photos. The project username belongs only in `FUNDING.yml` and in project URLs.

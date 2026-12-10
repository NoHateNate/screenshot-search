import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  INSTALL_INSTRUCTIONS,
  currentDisplayMode,
  isInstalledDisplay,
  shortcutAction,
} from "./install.js";

const root = new URL("./", import.meta.url);

function read(name) {
  return readFileSync(new URL(name, root), "utf8");
}

test("the install button hides only when the app is already installed", () => {
  assert.equal(isInstalledDisplay("browser"), false);
  assert.equal(isInstalledDisplay("fullscreen"), false);
  assert.equal(isInstalledDisplay("minimal-ui"), false);
  assert.equal(isInstalledDisplay("standalone"), true);
  assert.equal(isInstalledDisplay("window-controls-overlay"), true);
  assert.equal(isInstalledDisplay("browser", true), true);
  assert.match(INSTALL_INSTRUCTIONS, /App available/);
  assert.match(INSTALL_INSTRUCTIONS, /Settings menu/);
  assert.match(INSTALL_INSTRUCTIONS, /Apps/);
  assert.match(INSTALL_INSTRUCTIONS, /Install/);
});

test("display mode follows the first matching query", () => {
  assert.equal(currentDisplayMode(undefined), "browser");
  const standalone = currentDisplayMode((query) => ({ matches: query.includes("standalone") }));
  assert.equal(standalone, "standalone");
  const overlay = currentDisplayMode((query) => ({
    matches: query.includes("window-controls-overlay"),
  }));
  assert.equal(overlay, "window-controls-overlay");
  assert.equal(
    currentDisplayMode(() => {
      throw new Error("blocked");
    }),
    "browser",
  );
});

test("shortcuts open add folder or search and ignore anything else", () => {
  assert.equal(shortcutAction("?action=add-folder"), "add-folder");
  assert.equal(shortcutAction("action=search"), "search");
  assert.equal(shortcutAction("?action=search&q=invoice"), "search");
  assert.equal(shortcutAction("?action=delete"), "");
  assert.equal(shortcutAction(""), "");
  assert.equal(shortcutAction("?q=1"), "");
});

test("the manifest and page meet the desktop install checks", () => {
  const manifest = JSON.parse(read("manifest.webmanifest"));
  const html = read("index.html");
  const app = read("app.js");
  const sw = read("sw.js");
  const css = read("styles.css");
  assert.equal(typeof manifest.name, "string");
  assert.ok(manifest.name.length > 0);
  assert.equal(typeof manifest.short_name, "string");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.scope, "./");
  assert.ok(manifest.icons.some((icon) => icon.sizes === "192x192" && icon.type === "image/png"));
  assert.ok(manifest.icons.some((icon) => icon.sizes === "512x512" && icon.type === "image/png"));
  const shortcuts = manifest.shortcuts.map((item) => item.name);
  assert.deepEqual(shortcuts, ["Add folder", "Search"]);
  for (const item of manifest.shortcuts) {
    assert.match(item.url, /^\.\/\?action=/);
    assert.ok(item.icons.some((icon) => icon.sizes === "192x192"));
  }
  assert.match(html, /rel="manifest"/);
  assert.match(html, /id="install-app"/);
  assert.match(app, /beforeinstallprompt/);
  assert.match(app, /appinstalled/);
  assert.match(app, /display-mode: standalone/);
  assert.match(app, /serviceWorker\.register/);
  assert.match(sw, /addEventListener\("fetch"/);
  assert.match(sw, /addEventListener\("install"/);
  assert.match(css, /display-mode:\s*standalone/);
  assert.match(read("README.md"), /Install app/);
  assert.match(read("README.md"), /webkitdirectory/);
  assert.match(read("README.md"), /screenshot-search-v6/);
});

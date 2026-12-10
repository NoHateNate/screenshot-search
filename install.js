// Desktop install. The button calls beforeinstallprompt when the browser
// saved one. Otherwise it shows how to install from Edge's own UI.
// The button stays hidden when the app is already running in its own window.

export const INSTALL_INSTRUCTIONS =
  "In Edge, use the App available icon in the address bar, or open the Settings menu and choose Apps, then Install.";

export function isInstalledDisplay(displayMode, iosStandalone = false) {
  if (iosStandalone === true) return true;
  return displayMode === "standalone" || displayMode === "window-controls-overlay";
}

export function currentDisplayMode(matchMedia) {
  if (typeof matchMedia !== "function") return "browser";
  const modes = ["standalone", "window-controls-overlay", "minimal-ui", "fullscreen"];
  for (const mode of modes) {
    let query = null;
    try {
      query = matchMedia(`(display-mode: ${mode})`);
    } catch {
      return "browser";
    }
    if (query && query.matches) return mode;
  }
  return "browser";
}

export function shortcutAction(search) {
  const query = String(search || "").replace(/^\?/, "");
  let action = "";
  try {
    action = new URLSearchParams(query).get("action") || "";
  } catch {
    return "";
  }
  if (action === "add-folder" || action === "search") return action;
  return "";
}

// Desktop install. The button calls beforeinstallprompt when the browser
// saved one. Otherwise it shows how to install from the browser's own menu.
// The button stays hidden when the app is already running in its own window.

export const INSTALL_INSTRUCTIONS =
  "No install prompt came from this browser. In Chrome or Edge, use the install icon in the address bar, or open the browser menu and look under Apps or Save and share for Install. In Safari, choose File, then Add to Dock. In Firefox, use the Firefox add-on instead.";

// The Android app adds this to its user agent. The download section is hidden there.
export const APP_USER_AGENT_MARK = "ScreenshotSearchApp";

export function isAndroidApp(userAgent) {
  return String(userAgent || "").includes(APP_USER_AGENT_MARK);
}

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

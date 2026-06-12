// Expose the desktop shell version to the remote Memos page.
//
// The web app is loaded from the loopback Memos server, so it should not rely on
// app-defined Tauri commands. Keep this bridge narrow: current version plus the
// same external-url event path used by external-links.js.
(function () {
  const version = "__NO1_MEMOS_DESKTOP_VERSION__";

  const openExternal = (url) => {
    try {
      const parsed = new URL(url);
      if (!/^(https?|mailto):$/.test(parsed.protocol)) {
        return;
      }
    } catch {
      return;
    }

    if (!window.__TAURI_INTERNALS__ || typeof window.__TAURI_INTERNALS__.invoke !== "function") {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }

    window.__TAURI_INTERNALS__
      .invoke("plugin:event|emit", { event: "desktop-open-external", payload: url })
      .catch(() => {});
  };

  window.__NO1_MEMOS_DESKTOP__ = Object.freeze({
    version,
    openExternal,
  });

  window.dispatchEvent(new CustomEvent("no1-memos-desktop-ready", { detail: { version } }));
})();

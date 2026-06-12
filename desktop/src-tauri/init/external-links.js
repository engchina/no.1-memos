// Open external links in the system browser.
// The Tauri webview has no new-window handler, so target="_blank" clicks and
// window.open() calls are silently dropped. Intercept them and forward the URL
// to the Rust side as an event (remote origins cannot invoke app commands, see
// zoom.js), which opens it with the system default handler.
(function () {
  if (!window.__TAURI_INTERNALS__ || typeof window.__TAURI_INTERNALS__.invoke !== "function") {
    return;
  }

  const openExternal = (url) => {
    window.__TAURI_INTERNALS__
      .invoke("plugin:event|emit", { event: "desktop-open-external", payload: url })
      .catch(() => {});
  };

  const shouldIntercept = (url, target) => {
    if (!/^(https?|mailto):$/.test(url.protocol)) {
      return false;
    }
    // Cross-origin links always leave the app; same-origin links only when the
    // page asked for a new window (which the webview would otherwise drop).
    return url.origin !== window.location.origin || target === "_blank";
  };

  window.addEventListener(
    "click",
    (event) => {
      if (event.defaultPrevented || event.button !== 0) {
        return;
      }
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!anchor) {
        return;
      }
      let url;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (!shouldIntercept(url, anchor.target)) {
        return;
      }
      event.preventDefault();
      openExternal(url.href);
    },
    { capture: true },
  );

  const originalOpen = window.open.bind(window);
  window.open = (url, target, features) => {
    try {
      const resolved = new URL(url, window.location.href);
      if (shouldIntercept(resolved, target || "_blank")) {
        openExternal(resolved.href);
        return null;
      }
    } catch {
      // Not a parseable URL; let the webview handle it.
    }
    return originalOpen(url, target, features);
  };
})();

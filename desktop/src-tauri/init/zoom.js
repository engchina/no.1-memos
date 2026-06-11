// Browser-like zoom shortcuts for the desktop app.
// Injected into every page (including the local memos server) as a Tauri
// initialization script, so the memos web frontend stays untouched.
(function () {
  if (!window.__TAURI_INTERNALS__ || typeof window.__TAURI_INTERNALS__.invoke !== "function") {
    return;
  }
  // App-defined commands cannot be granted to remote origins by Tauri's ACL,
  // but `core:default` allows event emission — so zoom actions are sent as
  // events and handled by a listener on the Rust side.
  const invoke = (action) => {
    window.__TAURI_INTERNALS__
      .invoke("plugin:event|emit", { event: "desktop-zoom", payload: action })
      .catch(() => {});
  };

  window.addEventListener(
    "keydown",
    (event) => {
      const modifier = event.ctrlKey || event.metaKey;
      if (!modifier || event.altKey) {
        return;
      }
      // event.code keeps working regardless of keyboard layout or shift state.
      switch (event.code) {
        case "Equal": // Ctrl + = / Ctrl + + (main row)
        case "NumpadAdd":
          event.preventDefault();
          invoke("in");
          break;
        case "Minus":
        case "NumpadSubtract":
          event.preventDefault();
          invoke("out");
          break;
        case "Digit0":
        case "Numpad0":
          event.preventDefault();
          invoke("reset");
          break;
        default:
          break;
      }
    },
    { capture: true },
  );

  // Ctrl + mouse wheel, like browsers.
  window.addEventListener(
    "wheel",
    (event) => {
      if (!event.ctrlKey) {
        return;
      }
      event.preventDefault();
      invoke(event.deltaY < 0 ? "in" : "out");
    },
    { capture: true, passive: false },
  );
})();

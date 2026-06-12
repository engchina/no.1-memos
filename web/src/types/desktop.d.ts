interface No1MemosDesktopBridge {
  version: string;
  openExternal: (url: string) => void;
}

interface TauriInternalsBridge {
  invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
}

interface Window {
  __NO1_MEMOS_DESKTOP__?: No1MemosDesktopBridge;
  __TAURI_INTERNALS__?: TauriInternalsBridge;
}

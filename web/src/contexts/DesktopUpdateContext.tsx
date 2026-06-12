import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import DesktopUpdateDialog from "@/components/DesktopUpdateDialog";
import {
  type AvailableRelease,
  checkForDesktopAppUpdate,
  GITHUB_RELEASES_URL,
  getDesktopAppVersion,
  getReleaseDownloadUrl,
  isDesktopApp,
  openUpdateUrl,
  shouldAutoCheckUpdates,
  shouldShowUpdateDialog,
  type UpdateActionSource,
} from "@/lib/desktop-update";

interface DesktopUpdateSettings {
  autoCheckEnabled: boolean;
  lastCheckedAt: number | null;
  skippedVersion: string | null;
}

interface DesktopUpdateContextValue {
  isDesktop: boolean;
  currentVersion: string;
  autoCheckEnabled: boolean;
  lastCheckedAt: number | null;
  isChecking: boolean;
  setAutoCheckEnabled: (enabled: boolean) => void;
  runManualUpdateCheck: () => Promise<void>;
  openReleasesPage: () => Promise<void>;
}

const UPDATE_SETTINGS_STORAGE_KEY = "no1-memos-desktop-update-settings";
const DEFAULT_UPDATE_SETTINGS: DesktopUpdateSettings = {
  autoCheckEnabled: true,
  lastCheckedAt: null,
  skippedVersion: null,
};

const FALLBACK_DESKTOP_UPDATE_CONTEXT: DesktopUpdateContextValue = {
  isDesktop: false,
  currentVersion: "0.0.0",
  autoCheckEnabled: false,
  lastCheckedAt: null,
  isChecking: false,
  setAutoCheckEnabled: () => undefined,
  runManualUpdateCheck: async () => undefined,
  openReleasesPage: async () => undefined,
};

const DesktopUpdateContext = createContext<DesktopUpdateContextValue>(FALLBACK_DESKTOP_UPDATE_CONTEXT);

function readDesktopUpdateSettings(): DesktopUpdateSettings {
  if (typeof window === "undefined") return DEFAULT_UPDATE_SETTINGS;

  try {
    const raw = window.localStorage.getItem(UPDATE_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_UPDATE_SETTINGS;

    const parsed = JSON.parse(raw) as Partial<DesktopUpdateSettings>;
    return {
      autoCheckEnabled: typeof parsed.autoCheckEnabled === "boolean" ? parsed.autoCheckEnabled : DEFAULT_UPDATE_SETTINGS.autoCheckEnabled,
      lastCheckedAt: typeof parsed.lastCheckedAt === "number" ? parsed.lastCheckedAt : DEFAULT_UPDATE_SETTINGS.lastCheckedAt,
      skippedVersion: typeof parsed.skippedVersion === "string" ? parsed.skippedVersion : DEFAULT_UPDATE_SETTINGS.skippedVersion,
    };
  } catch {
    return DEFAULT_UPDATE_SETTINGS;
  }
}

function writeDesktopUpdateSettings(settings: DesktopUpdateSettings): void {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(UPDATE_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // localStorage may be disabled; the in-memory state still works for this session.
  }
}

function toAvailableRelease(result: AvailableRelease | Omit<AvailableRelease, "hasUpdate">): AvailableRelease {
  return {
    ...result,
    hasUpdate: true,
  };
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function DesktopUpdateProvider({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<DesktopUpdateSettings>(() => readDesktopUpdateSettings());
  const [isChecking, setIsChecking] = useState(false);
  const [availableRelease, setAvailableRelease] = useState<AvailableRelease | null>(null);
  const [currentVersion, setCurrentVersion] = useState(() => getDesktopAppVersion());
  const isDesktop = isDesktopApp();
  const settingsRef = useRef(settings);
  const checkingRef = useRef(false);
  const autoCheckStartedRef = useRef(false);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    setCurrentVersion(getDesktopAppVersion());
  }, []);

  const updateSettings = useCallback((updater: (current: DesktopUpdateSettings) => DesktopUpdateSettings) => {
    const next = updater(settingsRef.current);
    settingsRef.current = next;
    writeDesktopUpdateSettings(next);
    setSettings(next);
  }, []);

  const setAutoCheckEnabled = useCallback(
    (enabled: boolean) => {
      updateSettings((current) => ({ ...current, autoCheckEnabled: enabled }));
    },
    [updateSettings],
  );

  const openReleasesPage = useCallback(async () => {
    try {
      await openUpdateUrl(GITHUB_RELEASES_URL);
    } catch (error) {
      toast.error(t("desktop-update.open-failed", { reason: toErrorMessage(error) }));
    }
  }, [t]);

  const runUpdateCheck = useCallback(
    async (source: UpdateActionSource) => {
      if (checkingRef.current) return;

      if (!isDesktopApp()) {
        if (source === "manual") await openReleasesPage();
        return;
      }

      checkingRef.current = true;
      setIsChecking(true);

      try {
        const result = await checkForDesktopAppUpdate();
        setCurrentVersion(result.currentVersion);

        updateSettings((current) => ({
          ...current,
          lastCheckedAt: Date.now(),
          skippedVersion: current.skippedVersion && current.skippedVersion !== result.latestVersion ? null : current.skippedVersion,
        }));

        if (!result.hasUpdate) {
          setAvailableRelease(null);
          if (source === "manual") {
            toast.success(t("desktop-update.up-to-date", { version: result.currentVersion }));
          }
          return;
        }

        const latestSettings = settingsRef.current;
        if (!shouldShowUpdateDialog(source, result.latestVersion, latestSettings.skippedVersion)) {
          return;
        }

        setAvailableRelease(toAvailableRelease(result));
      } catch (error) {
        const reason = toErrorMessage(error);
        if (source === "manual") {
          toast.error(t("desktop-update.check-failed", { reason }));
        } else {
          console.error("Automatic desktop update check failed:", error);
        }
      } finally {
        checkingRef.current = false;
        setIsChecking(false);
      }
    },
    [openReleasesPage, t, updateSettings],
  );

  const runManualUpdateCheck = useCallback(async () => {
    await runUpdateCheck("manual");
  }, [runUpdateCheck]);

  useEffect(() => {
    if (autoCheckStartedRef.current) return;
    if (!isDesktop) return;
    if (!shouldAutoCheckUpdates(settingsRef.current.autoCheckEnabled, settingsRef.current.lastCheckedAt)) return;

    autoCheckStartedRef.current = true;
    void runUpdateCheck("auto");
  }, [isDesktop, runUpdateCheck]);

  const closeUpdateDialog = useCallback(() => {
    setAvailableRelease(null);
  }, []);

  const skipAvailableVersion = useCallback(
    (version: string) => {
      updateSettings((current) => ({ ...current, skippedVersion: version }));
      setAvailableRelease(null);
      toast(t("desktop-update.skipped-version", { version }));
    },
    [t, updateSettings],
  );

  const downloadAvailableVersion = useCallback(
    async (release: AvailableRelease) => {
      try {
        await openUpdateUrl(getReleaseDownloadUrl(release));
        setAvailableRelease(null);
      } catch (error) {
        toast.error(t("desktop-update.open-failed", { reason: toErrorMessage(error) }));
      }
    },
    [t],
  );

  const value = useMemo<DesktopUpdateContextValue>(
    () => ({
      isDesktop,
      currentVersion,
      autoCheckEnabled: settings.autoCheckEnabled,
      lastCheckedAt: settings.lastCheckedAt,
      isChecking,
      setAutoCheckEnabled,
      runManualUpdateCheck,
      openReleasesPage,
    }),
    [currentVersion, isChecking, isDesktop, openReleasesPage, runManualUpdateCheck, setAutoCheckEnabled, settings],
  );

  return (
    <DesktopUpdateContext.Provider value={value}>
      {children}
      <DesktopUpdateDialog
        open={availableRelease !== null}
        release={availableRelease}
        onClose={closeUpdateDialog}
        onDownload={downloadAvailableVersion}
        onSkip={skipAvailableVersion}
      />
    </DesktopUpdateContext.Provider>
  );
}

export function useDesktopUpdate(): DesktopUpdateContextValue {
  return useContext(DesktopUpdateContext);
}

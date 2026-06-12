import { DownloadIcon, ExternalLinkIcon, RefreshCwIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useDesktopUpdate } from "@/contexts/DesktopUpdateContext";
import { cn } from "@/lib/utils";
import SettingGroup from "./SettingGroup";

export default function DesktopUpdateSection() {
  const { t, i18n } = useTranslation();
  const {
    isDesktop,
    currentVersion,
    autoCheckEnabled,
    lastCheckedAt,
    isChecking,
    setAutoCheckEnabled,
    runManualUpdateCheck,
    openReleasesPage,
  } = useDesktopUpdate();

  const lastCheckedText =
    lastCheckedAt === null
      ? t("desktop-update.never-checked")
      : new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(lastCheckedAt));

  return (
    <SettingGroup
      showSeparator
      title={t("desktop-update.section-title")}
      description={isDesktop ? t("desktop-update.section-description") : t("desktop-update.browser-description")}
      actions={
        <Badge variant="outline" className="font-mono">
          v{currentVersion}
        </Badge>
      }
    >
      <div className="rounded-lg border border-border bg-muted/20 px-3 py-3">
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">{t("desktop-update.status-title")}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t("desktop-update.last-checked", { time: lastCheckedText })}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button type="button" onClick={() => void runManualUpdateCheck()} disabled={isChecking}>
              <RefreshCwIcon className={cn("size-4", isChecking && "animate-spin")} />
              {isChecking ? t("desktop-update.checking") : t("desktop-update.check-for-updates")}
            </Button>
            <Button type="button" variant="outline" onClick={() => void openReleasesPage()}>
              <ExternalLinkIcon className="size-4" />
              {t("desktop-update.github-releases")}
            </Button>
          </div>
        </div>

        {isDesktop && (
          <label className="mt-4 flex cursor-pointer items-center justify-between gap-3 border-t border-border pt-3">
            <span className="flex min-w-0 items-center gap-2 text-sm text-foreground">
              <DownloadIcon className="size-4 text-muted-foreground" />
              {t("desktop-update.auto-check")}
            </span>
            <Switch checked={autoCheckEnabled} onCheckedChange={setAutoCheckEnabled} />
          </label>
        )}
      </div>
    </SettingGroup>
  );
}

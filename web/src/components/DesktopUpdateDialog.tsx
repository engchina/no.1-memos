import { DownloadIcon, ExternalLinkIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { type AvailableRelease, formatPublishedAt, normalizeReleaseNotes } from "@/lib/desktop-update";

interface DesktopUpdateDialogProps {
  open: boolean;
  release: AvailableRelease | null;
  onClose: () => void;
  onDownload: (release: AvailableRelease) => Promise<void>;
  onSkip: (version: string) => void;
}

export default function DesktopUpdateDialog({ open, release, onClose, onDownload, onSkip }: DesktopUpdateDialogProps) {
  const { t, i18n } = useTranslation();
  const [openingDownload, setOpeningDownload] = useState(false);

  const releaseNotes = useMemo(() => (release ? normalizeReleaseNotes(release.releaseNotes) : ""), [release]);
  const publishedAt = release ? formatPublishedAt(release.publishedAt, i18n.language) : null;

  if (!release) return null;

  const handleDownload = async () => {
    setOpeningDownload(true);
    try {
      await onDownload(release);
    } finally {
      setOpeningDownload(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => (nextOpen ? undefined : onClose())}>
      <DialogContent size="lg" className="gap-0 overflow-hidden p-0">
        <div className="flex min-h-0 flex-col">
          <DialogHeader className="border-b border-border px-5 py-4">
            <div className="flex min-w-0 items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <DownloadIcon className="size-5" />
              </div>
              <div className="min-w-0 flex-1">
                <DialogTitle>{t("desktop-update.dialog-title")}</DialogTitle>
                <DialogDescription className="mt-1 leading-6">{t("desktop-update.dialog-description")}</DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <VersionCard label={t("desktop-update.current-version")} value={release.currentVersion} />
              <VersionCard label={t("desktop-update.latest-version")} value={release.latestVersion} accent />
            </div>

            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm">
              {publishedAt && (
                <span className="text-muted-foreground">
                  {t("desktop-update.published-at")}: <span className="font-medium text-foreground">{publishedAt}</span>
                </span>
              )}
              {release.assetName && (
                <Badge variant="secondary" className="max-w-full truncate">
                  {release.assetName}
                </Badge>
              )}
            </div>

            <section className="rounded-lg border border-border bg-muted/20">
              <div className="border-b border-border px-3 py-2 text-sm font-medium text-foreground">
                {t("desktop-update.release-notes")}
              </div>
              <div className="max-h-[min(18rem,42vh)] overflow-y-auto whitespace-pre-wrap px-3 py-3 text-sm leading-6 text-muted-foreground">
                {releaseNotes || t("desktop-update.release-notes-empty")}
              </div>
            </section>
          </div>

          <DialogFooter className="border-t border-border px-5 py-4">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="button" variant="outline" onClick={() => onSkip(release.latestVersion)}>
              {t("desktop-update.skip-version")}
            </Button>
            <Button type="button" onClick={() => void handleDownload()} disabled={openingDownload}>
              {release.downloadUrl ? <DownloadIcon className="size-4" /> : <ExternalLinkIcon className="size-4" />}
              {release.downloadUrl ? t("desktop-update.download-latest") : t("desktop-update.open-release")}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function VersionCard({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-lg border border-border bg-background px-3 py-3">
      <div className="text-xs font-medium uppercase text-muted-foreground">{label}</div>
      <div className={accent ? "mt-1 text-lg font-semibold text-primary" : "mt-1 text-lg font-semibold text-foreground"}>{value}</div>
    </div>
  );
}

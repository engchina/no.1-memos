export const GITHUB_RELEASES_URL = "https://github.com/engchina/no.1-memos/releases";
export const GITHUB_LATEST_RELEASE_API_URL = "https://api.github.com/repos/engchina/no.1-memos/releases/latest";
export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

export type UpdateActionSource = "manual" | "auto";

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
}

interface GitHubLatestReleaseResponse {
  tag_name: string;
  html_url: string;
  body?: string | null;
  published_at?: string | null;
  assets?: GitHubReleaseAsset[];
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  downloadUrl: string | null;
  assetName: string | null;
  releaseNotes: string;
  publishedAt: string | null;
}

export interface AvailableRelease extends UpdateCheckResult {
  hasUpdate: true;
}

type UpdatePlatform = "windows" | "macos" | "linux" | "other";
type UpdateArchitecture = "x86_64" | "aarch64" | "x86" | "other";

interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

const SEMVER_PATTERN = /^[vV]?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/u;

export function isDesktopApp(): boolean {
  return typeof window !== "undefined" && Boolean(window.__NO1_MEMOS_DESKTOP__ || window.__TAURI_INTERNALS__);
}

export function getDesktopAppVersion(): string {
  if (typeof window === "undefined") {
    return "0.0.0";
  }

  const version = window.__NO1_MEMOS_DESKTOP__?.version;
  return normalizeVersion(version ?? "") ?? "0.0.0";
}

export function normalizeVersion(value: string): string | null {
  const match = value.trim().match(SEMVER_PATTERN);
  if (!match) return null;

  const [, major, minor, patch, prerelease] = match;
  return `${Number(major)}.${Number(minor)}.${Number(patch)}${prerelease ? `-${prerelease}` : ""}`;
}

function parseVersion(value: string): ParsedVersion | null {
  const normalized = normalizeVersion(value);
  if (!normalized) return null;

  const match = normalized.match(SEMVER_PATTERN);
  if (!match) return null;

  const [, major, minor, patch, prerelease] = match;
  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    prerelease: prerelease ?? null,
  };
}

export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);

  if (!left && !right) return 0;
  if (!left) return -1;
  if (!right) return 1;

  for (const key of ["major", "minor", "patch"] as const) {
    if (left[key] !== right[key]) {
      return left[key] > right[key] ? 1 : -1;
    }
  }

  return comparePrerelease(left.prerelease, right.prerelease);
}

function comparePrerelease(a: string | null, b: string | null): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;

  const leftParts = a.split(".");
  const rightParts = b.split(".");
  const length = Math.max(leftParts.length, rightParts.length);

  for (let index = 0; index < length; index += 1) {
    const left = leftParts[index];
    const right = rightParts[index];
    if (left === undefined) return -1;
    if (right === undefined) return 1;
    if (left === right) continue;

    const leftNumeric = /^\d+$/u.test(left);
    const rightNumeric = /^\d+$/u.test(right);

    if (leftNumeric && rightNumeric) {
      const leftNumber = Number(left);
      const rightNumber = Number(right);
      if (leftNumber !== rightNumber) return leftNumber > rightNumber ? 1 : -1;
      continue;
    }

    if (leftNumeric) return -1;
    if (rightNumeric) return 1;

    return left > right ? 1 : -1;
  }

  return 0;
}

export function shouldAutoCheckUpdates(autoCheckEnabled: boolean, lastCheckedAt: number | null, now = Date.now()): boolean {
  if (!autoCheckEnabled) return false;
  if (lastCheckedAt === null) return true;
  return now - lastCheckedAt >= UPDATE_CHECK_INTERVAL_MS;
}

export function shouldShowUpdateDialog(source: UpdateActionSource, latestVersion: string, skippedVersion: string | null): boolean {
  return source === "manual" || skippedVersion !== latestVersion;
}

export async function checkForDesktopAppUpdate(): Promise<UpdateCheckResult> {
  const currentVersion = getDesktopAppVersion();
  const latestRelease = await fetchLatestRelease();
  const latestVersion = normalizeVersion(latestRelease.tag_name);

  if (!latestVersion) {
    throw new Error(`Invalid latest release version: ${latestRelease.tag_name}`);
  }

  const selectedAsset = selectBestReleaseAsset(latestRelease.assets ?? [], resolveClientPlatform(), resolveClientArchitecture());

  return {
    currentVersion,
    latestVersion,
    hasUpdate: compareVersions(latestVersion, currentVersion) > 0,
    releaseUrl: latestRelease.html_url,
    downloadUrl: selectedAsset?.browser_download_url ?? null,
    assetName: selectedAsset?.name ?? null,
    releaseNotes: (latestRelease.body ?? "").trim(),
    publishedAt: latestRelease.published_at ?? null,
  };
}

async function fetchLatestRelease(): Promise<GitHubLatestReleaseResponse> {
  const response = await fetch(GITHUB_LATEST_RELEASE_API_URL, {
    headers: {
      Accept: "application/vnd.github+json",
    },
  });

  if (!response.ok) {
    throw new Error(`GitHub Releases request failed: ${response.status}`);
  }

  return (await response.json()) as GitHubLatestReleaseResponse;
}

export function selectBestReleaseAsset(
  assets: GitHubReleaseAsset[],
  platform: UpdatePlatform = resolveClientPlatform(),
  architecture: UpdateArchitecture = resolveClientArchitecture(),
): GitHubReleaseAsset | null {
  let bestAsset: GitHubReleaseAsset | null = null;
  let bestScore: [number, number, number] | null = null;

  for (const asset of assets) {
    const score = scoreReleaseAsset(asset, platform, architecture);
    if (!score) continue;

    if (!bestScore || compareAssetScore(score, bestScore) > 0) {
      bestAsset = asset;
      bestScore = score;
    }
  }

  return bestAsset;
}

function scoreReleaseAsset(
  asset: GitHubReleaseAsset,
  platform: UpdatePlatform,
  architecture: UpdateArchitecture,
): [number, number, number] | null {
  const name = asset.name.toLowerCase();
  const extensionScore = platformExtensionScore(name, platform);
  if (extensionScore === null) return null;
  if (mentionsOtherPlatform(name, platform)) return null;

  const architectureScore = architectureMatchScore(name, architecture);
  if (architectureScore === null) return null;

  const genericScore = mentionsAnyArchitecture(name) ? 0 : 1;
  return [extensionScore, architectureScore, genericScore];
}

function compareAssetScore(a: [number, number, number], b: [number, number, number]): number {
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) {
      return a[index] > b[index] ? 1 : -1;
    }
  }
  return 0;
}

function platformExtensionScore(name: string, platform: UpdatePlatform): number | null {
  switch (platform) {
    case "windows":
      if (name.endsWith(".msi")) return 4;
      if (name.endsWith(".exe")) return 3;
      return null;
    case "macos":
      return name.endsWith(".dmg") ? 4 : null;
    case "linux":
      if (name.endsWith(".appimage")) return 4;
      if (name.endsWith(".deb")) return 3;
      if (name.endsWith(".rpm")) return 2;
      return null;
    case "other":
      return null;
  }
}

function mentionsOtherPlatform(name: string, platform: UpdatePlatform): boolean {
  const windowsTokens = ["windows", "win32", "win64", "pc-windows-msvc"];
  const macTokens = ["macos", "darwin", "apple-darwin", "osx"];
  const linuxTokens = ["linux", "unknown-linux", ".appimage", ".deb", ".rpm"];

  switch (platform) {
    case "windows":
      return containsAny(name, macTokens) || containsAny(name, linuxTokens);
    case "macos":
      return containsAny(name, windowsTokens) || containsAny(name, linuxTokens);
    case "linux":
      return containsAny(name, windowsTokens) || containsAny(name, macTokens);
    case "other":
      return false;
  }
}

function architectureMatchScore(name: string, architecture: UpdateArchitecture): number | null {
  const x64Tokens = ["x86_64", "x64", "amd64"];
  const arm64Tokens = ["arm64", "aarch64"];
  const x86Tokens = ["i686", "ia32", "x86"];

  const mentionsX64 = containsAny(name, x64Tokens);
  const mentionsArm64 = containsAny(name, arm64Tokens);
  const mentionsX86 = !mentionsX64 && containsAny(name, x86Tokens);

  switch (architecture) {
    case "x86_64":
      if (mentionsArm64 || mentionsX86) return null;
      return mentionsX64 ? 2 : 1;
    case "aarch64":
      if (mentionsX64 || mentionsX86) return null;
      return mentionsArm64 ? 2 : 1;
    case "x86":
      if (mentionsX64 || mentionsArm64) return null;
      return mentionsX86 ? 2 : 1;
    case "other":
      return 1;
  }
}

function mentionsAnyArchitecture(name: string): boolean {
  return containsAny(name, ["x86_64", "x64", "amd64", "arm64", "aarch64", "i686", "ia32", "x86"]);
}

function containsAny(value: string, tokens: string[]): boolean {
  return tokens.some((token) => value.includes(token));
}

export function resolveClientPlatform(userAgent = navigator.userAgent, platform = navigator.platform): UpdatePlatform {
  const value = `${platform} ${userAgent}`.toLowerCase();
  if (value.includes("win")) return "windows";
  if (value.includes("mac")) return "macos";
  if (value.includes("linux") || value.includes("x11")) return "linux";
  return "other";
}

export function resolveClientArchitecture(userAgent = navigator.userAgent, platform = navigator.platform): UpdateArchitecture {
  const value = `${platform} ${userAgent}`.toLowerCase();
  if (containsAny(value, ["arm64", "aarch64"])) return "aarch64";
  if (containsAny(value, ["win64", "x86_64", "x64", "amd64"])) return "x86_64";
  if (containsAny(value, ["i686", "ia32", "x86"])) return "x86";
  return "other";
}

export function getReleaseDownloadUrl(release: Pick<UpdateCheckResult, "downloadUrl" | "releaseUrl">): string {
  return release.downloadUrl ?? release.releaseUrl;
}

export function normalizeReleaseNotes(notes: string): string {
  const trimmed = notes.replace(/\r\n?/g, "\n").trim();
  if (!trimmed) return "";

  return trimmed
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/^[ \t]*[-*+]\s+/gm, "- ")
    .replace(/^[ \t]*>\s?/gm, "")
    .replace(/```/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function formatPublishedAt(publishedAt: string | null, locale: string): string | null {
  if (!publishedAt) return null;

  const date = new Date(publishedAt);
  if (Number.isNaN(date.getTime())) return null;

  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date);
}

export async function openUpdateUrl(url: string): Promise<void> {
  if (typeof window === "undefined") return;

  window.__NO1_MEMOS_DESKTOP__?.openExternal(url);
  if (window.__NO1_MEMOS_DESKTOP__) return;

  window.open(url, "_blank", "noopener,noreferrer");
}

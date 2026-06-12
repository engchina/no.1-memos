import { describe, expect, it } from "vitest";
import {
  compareVersions,
  type GitHubReleaseAsset,
  normalizeReleaseNotes,
  selectBestReleaseAsset,
  shouldAutoCheckUpdates,
} from "@/lib/desktop-update";

function asset(name: string): GitHubReleaseAsset {
  return {
    name,
    browser_download_url: `https://example.com/${encodeURIComponent(name)}`,
  };
}

describe("desktop update helpers", () => {
  it("compares semantic versions with optional v prefixes and prereleases", () => {
    expect(compareVersions("v0.2.0", "0.1.9")).toBe(1);
    expect(compareVersions("0.2.0", "v0.2.0")).toBe(0);
    expect(compareVersions("0.2.0", "0.2.0-rc.1")).toBe(1);
    expect(compareVersions("0.2.0-rc.2", "0.2.0-rc.1")).toBe(1);
  });

  it("checks automatically only after the configured interval", () => {
    expect(shouldAutoCheckUpdates(false, null, 1000)).toBe(false);
    expect(shouldAutoCheckUpdates(true, null, 1000)).toBe(true);
    expect(shouldAutoCheckUpdates(true, 1000, 1000 + 60 * 1000)).toBe(false);
    expect(shouldAutoCheckUpdates(true, 1000, 1000 + 24 * 60 * 60 * 1000)).toBe(true);
  });

  it("selects the best Windows desktop installer for x64 clients", () => {
    const selected = selectBestReleaseAsset(
      [
        asset("No.1 Memos_0.2.0_arm64-setup.exe"),
        asset("No.1 Memos_0.2.0_x64-setup.exe"),
        asset("No.1 Memos_0.2.0_x64_en-US.msi"),
        asset("memos_0.2.0_windows_amd64.zip"),
      ],
      "windows",
      "x86_64",
    );

    expect(selected?.name).toBe("No.1 Memos_0.2.0_x64_en-US.msi");
  });

  it("selects desktop assets and rejects other platforms", () => {
    expect(
      selectBestReleaseAsset([asset("No.1 Memos_0.2.0_x64_en-US.msi"), asset("No.1 Memos_0.2.0_aarch64.dmg")], "macos", "aarch64")?.name,
    ).toBe("No.1 Memos_0.2.0_aarch64.dmg");

    expect(
      selectBestReleaseAsset([asset("No.1 Memos_0.2.0_x64_en-US.msi"), asset("No.1 Memos_0.2.0_amd64.AppImage")], "linux", "x86_64")?.name,
    ).toBe("No.1 Memos_0.2.0_amd64.AppImage");
  });

  it("normalizes GitHub markdown release notes for compact display", () => {
    expect(normalizeReleaseNotes("## Changes\n\n- Added `updates`\n\n[Read more](https://example.com)")).toBe(
      "Changes\n\n- Added updates\n\nRead more",
    );
  });
});

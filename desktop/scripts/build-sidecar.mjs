#!/usr/bin/env node
// Builds the memos Go server as a Tauri sidecar binary.
//
// Usage:
//   node scripts/build-sidecar.mjs [--target <rust-triple>] [--skip-web]
//                                  [--if-missing] [--app-version <v>] [--commit <sha>]
//
// The binary is written to src-tauri/binaries/memos-<rust-triple>[.exe],
// which is the naming convention Tauri's `bundle.externalBin` expects.
import { execFileSync, execSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(desktopDir, "..");
const webDir = path.join(repoRoot, "web");

// Locate the Go toolchain: PATH first, then well-known install locations
// (fresh Windows shells often miss the PATH entry added by the installer).
function resolveGoBinary() {
  const candidates =
    process.platform === "win32"
      ? [
          "go",
          path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Go", "bin", "go.exe"),
          path.join(process.env.LOCALAPPDATA ?? "", "Programs", "Go", "bin", "go.exe"),
        ]
      : ["go", "/usr/local/go/bin/go", "/opt/homebrew/bin/go"];
  for (const candidate of candidates) {
    try {
      execFileSync(candidate, ["version"], { stdio: "ignore" });
      return candidate;
    } catch {
      // keep trying
    }
  }
  console.error(
    "Go toolchain not found. Install Go (https://go.dev/dl/) or add it to PATH.",
  );
  process.exit(1);
}

const args = process.argv.slice(2);
const flagValue = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const skipWeb = args.includes("--skip-web");
const ifMissing = args.includes("--if-missing");
const appVersion = flagValue("--app-version");
const commit = flagValue("--commit");

let target = flagValue("--target");
if (!target) {
  const rustcInfo = execSync("rustc -vV", { encoding: "utf8" });
  target = /host:\s*(\S+)/.exec(rustcInfo)?.[1];
  if (!target) {
    console.error("Unable to detect host target triple from `rustc -vV`.");
    process.exit(1);
  }
}

const extension = target.includes("windows") ? ".exe" : "";
const outputPath = path.join(desktopDir, "src-tauri", "binaries", `memos-${target}${extension}`);

if (ifMissing && existsSync(outputPath)) {
  console.log(`Sidecar already present, skipping build: ${outputPath}`);
  process.exit(0);
}

const goos = target.includes("windows")
  ? "windows"
  : target.includes("apple-darwin")
    ? "darwin"
    : "linux";
const goarch = target.startsWith("x86_64")
  ? "amd64"
  : target.startsWith("aarch64")
    ? "arm64"
    : undefined;
if (!goarch) {
  console.error(`Unsupported target triple: ${target}`);
  process.exit(1);
}

if (!skipWeb) {
  console.log("Building web frontend (embedded into the Go binary)...");
  execSync("pnpm install", { cwd: webDir, stdio: "inherit" });
  execSync("pnpm release", { cwd: webDir, stdio: "inherit" });
}

let ldflags = "-s -w";
if (appVersion) {
  ldflags += ` -X github.com/usememos/memos/internal/version.Version=${appVersion}`;
}
if (commit) {
  ldflags += ` -X github.com/usememos/memos/internal/version.Commit=${commit}`;
}

const goBinary = resolveGoBinary();
console.log(`Building memos sidecar for ${goos}/${goarch} -> ${outputPath}`);
mkdirSync(path.dirname(outputPath), { recursive: true });
rmSync(outputPath, { force: true });
execFileSync(
  goBinary,
  [
    "build",
    "-trimpath",
    `-ldflags=${ldflags}`,
    "-tags",
    "netgo,osusergo",
    "-o",
    outputPath,
    "./cmd/memos",
  ],
  {
    cwd: repoRoot,
    stdio: "inherit",
    env: {
      ...process.env,
      GOOS: goos,
      GOARCH: goarch,
      CGO_ENABLED: "0",
    },
  },
);

console.log("Sidecar build complete.");

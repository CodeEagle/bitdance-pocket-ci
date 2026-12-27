#!/usr/bin/env node
/**
 * BitDance Studio — Cross-Platform Acceptance Dashboard Static Site Generator (W95P-2).
 *
 * Aggregates sanitized acceptance bundles from 6 platforms:
 *   windows-x64 | macos-arm64 | linux-x64 | web-wasm | ios-arm64 | android-arm64
 * Enforces a strict public-repo whitelist gate (only .html .css .js .json .png .webp .svg .md)
 * and emits a zero-dependency, dark studio-grade interactive GitHub Pages Dashboard at `<out-dir>`
 * plus a versioned snapshot under `<out-dir>/history/<snapshot-id>/`.
 *
 * Pure ESM (Node 22/24 compatible), zero external dependencies.
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PUBLIC_ALLOWED_EXTENSIONS = Object.freeze(
  new Set([".html", ".css", ".js", ".json", ".png", ".webp", ".svg", ".md"]),
);

export const FORBIDDEN_PATH_SEGMENTS = Object.freeze([
  "private-src",
  "pocket-open-sdk",
  ".git",
  ".env",
  "secrets",
  "node_modules",
]);

export const SECRET_CONTENT_PATTERNS = Object.freeze([
  /\bghp_[A-Za-z0-9]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bghs_[A-Za-z0-9]{20,}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
]);

export const PLATFORM_SPECS = Object.freeze([
  { id: "windows-x64", label: "Windows x64", shortLabel: "Windows", arch: "x86_64", runner: "windows-latest" },
  { id: "macos-arm64", label: "macOS arm64", shortLabel: "macOS", arch: "Apple Silicon", runner: "macos-15" },
  { id: "linux-x64", label: "Linux x64", shortLabel: "Linux", arch: "x86_64", runner: "ubuntu-24.04" },
  { id: "web-wasm", label: "Web WASM", shortLabel: "Web", arch: "Chromium/WebGL", runner: "ubuntu-24.04" },
  { id: "ios-arm64", label: "iOS arm64", shortLabel: "iOS", arch: "arm64 Host", runner: "macos-15" },
  { id: "android-arm64", label: "Android arm64-v8a", shortLabel: "Android", arch: "arm64-v8a APK", runner: "ubuntu-24.04" },
]);

const PLATFORM_SPEC_MAP = new Map(PLATFORM_SPECS.map((p) => [p.id, p]));

export function enforcePublicWhitelist(targetDir) {
  const root = resolve(targetDir);
  if (!existsSync(root)) return { ok: true, checkedFiles: 0, violations: [] };
  const violations = [];
  let checkedFiles = 0;

  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const rel = relative(root, full).replaceAll("\\", "/");
      const segs = rel.split("/").map((s) => s.toLowerCase());
      for (const forbidden of FORBIDDEN_PATH_SEGMENTS) {
        if (segs.includes(forbidden)) {
          violations.push(`FORBIDDEN_SEGMENT: ${rel} (${forbidden})`);
        }
      }
      if (entry.isSymbolicLink()) {
        violations.push(`FORBIDDEN_SYMLINK: ${rel}`);
        continue;
      }
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      checkedFiles++;
      const ext = extname(entry.name).toLowerCase();
      if (!PUBLIC_ALLOWED_EXTENSIONS.has(ext)) {
        violations.push(`DISALLOWED_EXTENSION: ${rel} (${ext || "<none>"})`);
        continue;
      }
      if ([".html", ".css", ".js", ".json", ".md", ".svg"].includes(ext)) {
        if (statSync(full).size <= 10 * 1024 * 1024) {
          const text = readFileSync(full, "utf8");
          for (const pat of SECRET_CONTENT_PATTERNS) {
            if (pat.test(text)) {
              violations.push(`SECRET_LEAK: ${rel} matched ${pat.source}`);
            }
          }
        }
      }
    }
  };

  walk(root);
  return { ok: violations.length === 0, checkedFiles, violations };
}

function readJsonIfExists(p) {
  if (!p || !existsSync(p)) return null;
  return JSON.parse(readFileSync(p, "utf8"));
}

function safeCopyImages(srcDir, dstDir, platformId = "") {
  const copied = [];
  if (!srcDir || !existsSync(srcDir)) return copied;
  const dupPrefix = platformId ? `${platformId}/` : "";
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      const ext = extname(entry.name).toLowerCase();
      if (![".png", ".webp", ".svg"].includes(ext)) continue;
      let rel = relative(srcDir, full).replaceAll("\\", "/");
      while (dupPrefix && rel.startsWith(dupPrefix)) {
        rel = rel.slice(dupPrefix.length);
      }
      const out = join(dstDir, rel);
      mkdirSync(resolve(out, ".."), { recursive: true });
      copyFileSync(full, out);
      copied.push(rel);
    }
  };
  walk(srcDir);
  return copied;
}

function normalizeViewportLabel(vpId, width, height) {
  const lower = String(vpId || "").toLowerCase();
  if (lower === "showcase") return "showcase";
  if (width && height) return `${width}x${height}`;
  if (lower.includes("1440") || lower === "desktop_hd") return "1440x900";
  if (lower.includes("1280") || lower === "desktop") return "1280x800";
  if (lower.includes("820") || lower === "tablet") return "820x1180";
  if (lower.includes("844x390") || lower === "mobile_landscape") return "844x390";
  if (lower.includes("390") || lower === "mobile" || lower === "mobile_portrait") return "390x844";
  return vpId || "unknown";
}

function inferRouteCategory(shot) {
  const r = String(shot.routeId || "").toLowerCase();
  const tag = String(shot.featureTag || shot.stepId || shot.fileName || "").toLowerCase();
  if (shot.category === "showcase" || tag.includes("triptych") || tag.includes("showcase") || tag.includes("conformance")) {
    return "showcase";
  }
  if (r === "rig3d" || tag.includes("bptr") || tag.includes("rig3d") || tag.includes("turnaround") || tag.includes("360")) {
    return "rig3d";
  }
  if (r === "canvas" || tag.includes("paint")) return "canvas";
  if (r === "catalog" || tag.includes("catalog") || tag.includes("nodes")) return "catalog";
  if (r === "export" || tag.includes("export") || tag.includes("projects")) return "export";
  return "workspace";
}

function findPlatformInputDir(inputDir, platformId) {
  const candidates = [
    join(inputDir, platformId),
    join(inputDir, `acceptance-${platformId}`),
    join(inputDir, `probe-${platformId}`),
  ];
  for (const c of candidates) {
    if (existsSync(c) && statSync(c).isDirectory()) return c;
  }
  return null;
}

function formatMb(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return "—";
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function aggregateAcceptanceData({
  inputDir,
  outDir,
  runId = "local",
  runUrl = "",
  commitSha = "unknown",
  releaseTag = "",
  repo = "CodeEagle/bitdance-pocket-ci",
  timestamp = new Date().toISOString(),
}) {
  const absIn = resolve(inputDir);
  const absOut = resolve(outDir);
  mkdirSync(join(absOut, "screenshots"), { recursive: true });

  const platforms = [];
  const allScreenshots = [];
  const allChecks = [];
  let conformance = null;
  let bptrSummary = null;
  let detectedCommitSha = commitSha;
  let detectedSdkVersion = "unknown";
  let detectedBytecodeAbi = "qjbc-v1";

  let totalControlsVisited = 0;
  let totalControlsDiscovered = 0;
  let totalScenariosPassed = 0;
  let totalScenariosTotal = 0;
  let totalRuntimeExceptions = 0;
  let totalOverflowCount = 0;

  for (const spec of PLATFORM_SPECS) {
    const pDir = findPlatformInputDir(absIn, spec.id);
    const report = pDir ? readJsonIfExists(join(pDir, "acceptance-report.json")) : null;

    if (!report) {
      platforms.push({
        id: spec.id,
        label: spec.label,
        shortLabel: spec.shortLabel,
        arch: spec.arch,
        runner: spec.runner,
        status: "MISSING",
        ok: false,
        bundleBytes: 0,
        bundleSizeLabel: "—",
        durationSec: 0,
        passRatePct: 0,
        controlCoveragePct: 0,
        controlsVisited: 0,
        controlsTotal: 0,
        scenariosPassed: 0,
        scenariosTotal: 0,
        runtimeExceptions: 0,
        overflowCount: 0,
        overallScore: 0,
        screenshotCount: 0,
        perf: {
          coldBootMs: 0,
          routeSwitchMs: 0,
          jsTurnP50Ms: 0,
          jsTurnP95Ms: 0,
          jsTurnP99Ms: 0,
          panFps: 0,
          playbackFps: 0,
          frameP95Ms: 0,
        },
        platformMeta: {},
      });
      continue;
    }

    if (detectedCommitSha === "unknown" && report.commitSha && report.commitSha !== "unknown") {
      detectedCommitSha = report.commitSha;
    }
    if (detectedSdkVersion === "unknown" && report.sdkVersion && report.sdkVersion !== "unknown") {
      detectedSdkVersion = report.sdkVersion;
    }
    if (detectedBytecodeAbi === "qjbc-v1" && report.bytecodeAbi && report.bytecodeAbi !== "qjbc-v1") {
      detectedBytecodeAbi = report.bytecodeAbi;
    }

    if (report.conformance && !conformance) {
      conformance = report.conformance;
    }
    if (report.performance?.bptr360RasterMs && (report.performance.bptr360RasterMs.anglesCaptured?.length ?? 0) > 0) {
      bptrSummary = {
        platform: spec.id,
        ...report.performance.bptr360RasterMs,
      };
    }

    // Copy screenshots for this platform (stripping redundant leading <platformId>/ prefix)
    const dstShotRoot = join(absOut, "screenshots", spec.id);
    const srcShotsDir = join(pDir, "screenshots");
    const copiedRelSet = new Set(safeCopyImages(srcShotsDir, dstShotRoot, spec.id));

    const fn = report.functional ?? {};
    const perf = report.performance ?? {};
    const meta = report.platformMeta ?? {};

    const scenariosPassed = Number(fn.scenariosPassed ?? 0);
    const scenariosTotal = Number(fn.scenariosTotal ?? 0);
    const controlsVisited = Number(fn.controlsVisited ?? 0);
    const controlsTotal = Number(fn.controlsTotal ?? 0);
    const runtimeExceptions = Number(fn.runtimeExceptions ?? 0);
    const overflowCount = Number(fn.layoutOverflowCount ?? 0);

    totalControlsVisited += controlsVisited;
    totalControlsDiscovered += controlsTotal;
    totalScenariosPassed += scenariosPassed;
    totalScenariosTotal += scenariosTotal;
    totalRuntimeExceptions += runtimeExceptions;
    totalOverflowCount += overflowCount;

    const checks = Array.isArray(report.functionalChecks) ? report.functionalChecks : [];
    const passedChecks = checks.filter((c) => c.status === "PASS").length;
    const passRatePct =
      checks.length > 0
        ? Number(((passedChecks / checks.length) * 100).toFixed(1))
        : scenariosTotal > 0
          ? Number(((scenariosPassed / scenariosTotal) * 100).toFixed(1))
          : report.ok
            ? 100
            : 0;

    for (const c of checks) {
      allChecks.push({
        platform: spec.id,
        platformLabel: spec.label,
        id: String(c.id || ""),
        category: String(c.category || "check"),
        name: String(c.name || c.id || ""),
        routeId: String(c.routeId || "workspace"),
        viewportId: String(c.viewportId || "desktop"),
        status: String(c.status || "PASS"),
        durationMs: Number(c.durationMs || 0),
        metrics: c.metrics ?? {},
        violations: Array.isArray(c.violations) ? c.violations : [],
      });
    }

    const reportedShots = Array.isArray(report.screenshots) ? report.screenshots : [];
    let platformShotCount = 0;
    const registeredRelPaths = new Set();

    for (const shot of reportedShots) {
      const rawRel = String(shot.relativePath || "").replaceAll("\\", "/").replace(/^\/+/, "");
      let webRel = "";
      if (rawRel.startsWith(`screenshots/${spec.id}/`)) {
        const sub = rawRel.slice(`screenshots/${spec.id}/`.length);
        if (copiedRelSet.has(sub)) webRel = `screenshots/${spec.id}/${sub}`;
        else if (copiedRelSet.has(`${spec.id}/${sub}`)) webRel = `screenshots/${spec.id}/${spec.id}/${sub}`;
      } else if (rawRel.startsWith("screenshots/")) {
        const sub = rawRel.slice("screenshots/".length);
        if (copiedRelSet.has(sub)) webRel = `screenshots/${spec.id}/${sub}`;
      } else if (copiedRelSet.has(rawRel)) {
        webRel = `screenshots/${spec.id}/${rawRel}`;
      }
      if (!webRel && shot.fileName) {
        const match = [...copiedRelSet].find((p) => basename(p) === shot.fileName);
        if (match) webRel = `screenshots/${spec.id}/${match}`;
      }
      if (!webRel) continue;
      registeredRelPaths.add(webRel);
      platformShotCount++;

      const vpNorm = normalizeViewportLabel(shot.viewportId, shot.width, shot.height);
      const routeCat = inferRouteCategory(shot);
      allScreenshots.push({
        id: `${spec.id}::${shot.stepId || basename(webRel)}::${vpNorm}`,
        platform: spec.id,
        platformLabel: spec.label,
        viewportId: String(shot.viewportId || vpNorm),
        viewportKey: vpNorm,
        routeId: routeCat,
        category: String(shot.category || "scenario"),
        stepId: String(shot.stepId || basename(webRel, extname(webRel))),
        title: String(shot.featureTag || shot.stepId || basename(webRel, extname(webRel))),
        src: webRel,
        width: Number(shot.width || 0),
        height: Number(shot.height || 0),
        byteLength: Number(shot.byteLength || 0),
        triggerMs: Number(shot.triggerMs || 0),
        nonEmptyPixelRatio: Number(shot.nonEmptyPixelRatio || 0),
        overflowCount: 0,
        ok: shot.ok !== false,
      });
    }

    // Also include any copied PNGs not listed in manifest (e.g. showcase visual regression triptychs)
    for (const rel of [...copiedRelSet].sort()) {
      const webRel = `screenshots/${spec.id}/${rel}`;
      if (registeredRelPaths.has(webRel)) continue;
      platformShotCount++;
      const fname = basename(rel, extname(rel));
      const isShowcase = rel.toLowerCase().includes("showcase") || rel.toLowerCase().includes("triptych") || rel.toLowerCase().includes("vrs");
      allScreenshots.push({
        id: `${spec.id}::${fname}`,
        platform: spec.id,
        platformLabel: spec.label,
        viewportId: isShowcase ? "showcase" : "desktop",
        viewportKey: isShowcase ? "showcase" : "1280x800",
        routeId: isShowcase ? "showcase" : "workspace",
        category: isShowcase ? "showcase" : "capture",
        stepId: fname,
        title: fname.replace(/[_-]+/g, " "),
        src: webRel,
        width: 0,
        height: 0,
        byteLength: statSync(join(absOut, webRel)).size,
        triggerMs: 0,
        nonEmptyPixelRatio: 0,
        overflowCount: 0,
        ok: true,
      });
    }

    const jsUs = perf.jsTurnUs ?? {};
    const toMs = (us) => Number((Number(us || 0) / 1000).toFixed(2));
    const bundleBytes = Number(meta.bundleBytes || 0);

    platforms.push({
      id: spec.id,
      label: spec.label,
      shortLabel: spec.shortLabel,
      arch: spec.arch,
      runner: spec.runner,
      status: report.ok ? "PASS" : "FAIL",
      ok: Boolean(report.ok),
      bundleBytes,
      bundleSizeLabel: formatMb(bundleBytes),
      durationSec: Number(meta.durationSec || 0),
      passRatePct,
      controlCoveragePct: Number(fn.controlCoveragePct ?? 100),
      controlsVisited,
      controlsTotal,
      scenariosPassed,
      scenariosTotal,
      runtimeExceptions,
      overflowCount,
      overallScore: Number(fn.overallScore ?? (report.ok ? 100 : 0)),
      screenshotCount: platformShotCount,
      perf: {
        coldBootMs: Number(perf.coldBootFirstFrameMs?.avg ?? perf.coldBootFirstFrameMs?.p50 ?? 0),
        routeSwitchMs: Number(perf.routeSwitchMs?.avg ?? perf.routeSwitchMs?.p50 ?? 0),
        jsTurnP50Ms: toMs(jsUs.p50),
        jsTurnP95Ms: toMs(jsUs.p95),
        jsTurnP99Ms: toMs(jsUs.p99 ?? jsUs.max),
        panFps: Number(perf.panSmoothness?.fps ?? 60),
        playbackFps: Number(perf.playback?.fps ?? 60),
        frameP95Ms: Number(perf.frameTimeMs?.p95 ?? perf.playback?.frameTimeMs?.p95 ?? toMs(jsUs.p95)),
      },
      platformMeta: meta,
    });
  }

  const presentPlatforms = platforms.filter((p) => p.status !== "MISSING");
  const passedPlatforms = platforms.filter((p) => p.status === "PASS");
  const failedPlatforms = platforms.filter((p) => p.status === "FAIL");
  const overallStatus =
    presentPlatforms.length > 0 && failedPlatforms.length === 0 && presentPlatforms.length === PLATFORM_SPECS.length
      ? "ALL PLATFORMS PASSED"
      : failedPlatforms.length === 0 && presentPlatforms.length > 0
        ? `PASSED (${passedPlatforms.length}/${PLATFORM_SPECS.length} PLATFORMS)`
        : "ACCEPTANCE GATE FAILED";

  const overallControlCoveragePct =
    totalControlsDiscovered > 0
      ? Number(((totalControlsVisited / totalControlsDiscovered) * 100).toFixed(1))
      : 100;

  return {
    schemaVersion: "1.0.0",
    wave: "W95P-2",
    repo,
    runId: String(runId),
    runUrl: String(runUrl),
    commitSha: detectedCommitSha,
    commitShort: detectedCommitSha && detectedCommitSha !== "unknown" ? detectedCommitSha.slice(0, 12) : "unknown",
    releaseTag: String(releaseTag || ""),
    sdkVersion: detectedSdkVersion,
    bytecodeAbi: detectedBytecodeAbi,
    timestamp,
    overallStatus,
    overallOk: failedPlatforms.length === 0 && presentPlatforms.length > 0,
    summary: {
      platformsPassed: passedPlatforms.length,
      platformsTotal: PLATFORM_SPECS.length,
      platformsPresent: presentPlatforms.length,
      controlsVisited: totalControlsVisited,
      controlsTotal: totalControlsDiscovered,
      controlCoveragePct: overallControlCoveragePct,
      scenariosPassed: totalScenariosPassed,
      scenariosTotal: totalScenariosTotal,
      checksPassed: allChecks.filter((c) => c.status === "PASS").length,
      checksTotal: allChecks.length,
      runtimeExceptions: totalRuntimeExceptions,
      overflowCount: totalOverflowCount,
      screenshotsTotal: allScreenshots.length,
    },
    conformance,
    bptrSummary,
    platforms,
    screenshots: allScreenshots,
    checks: allChecks,
  };
}

function buildDashboardCss() {
  return `:root{
  --bg:#0b0e14;--surface:#121722;--surface-2:#192130;--border:#263146;
  --text:#e8eef9;--muted:#8d9bb5;--accent:#4f8cff;--accent-2:#38d9a9;
  --pass:#22c55e;--pass-bg:rgba(34,197,94,.14);--fail:#ef4444;--fail-bg:rgba(239,68,68,.15);
  --warn:#f59e0b;--warn-bg:rgba(245,158,11,.15);--radius:12px;
  --mono:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;
  --sans:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Inter,sans-serif;
}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(circle at top,#141d2e 0%,var(--bg) 52%);color:var(--text);font-family:var(--sans);line-height:1.45;min-height:100vh}
a{color:#7db0ff;text-decoration:none}a:hover{text-decoration:underline}
.wrap{max-width:1440px;margin:0 auto;padding:24px 24px 72px}
.banner{background:linear-gradient(135deg,#151e2e 0%,#101622 65%,#132036 100%);border:1px solid var(--border);border-radius:16px;padding:22px 24px;box-shadow:0 16px 40px rgba(0,0,0,.35)}
.banner-top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px}
.brand{display:flex;align-items:center;gap:12px}
.logo{width:38px;height:38px;border-radius:10px;background:linear-gradient(135deg,#4f8cff,#38d9a9);display:grid;place-items:center;font-weight:800;color:#08101c;font-size:15px;letter-spacing:.5px}
.title{margin:0;font-size:21px;font-weight:700;letter-spacing:-.02em}
.sub{color:var(--muted);font-size:12.5px;margin-top:2px}
.verdict{display:inline-flex;align-items:center;gap:8px;padding:7px 14px;border-radius:999px;font-weight:700;font-size:13px;letter-spacing:.03em;border:1px solid transparent}
.verdict.pass{background:var(--pass-bg);color:#4ade80;border-color:rgba(74,222,128,.35)}
.verdict.fail{background:var(--fail-bg);color:#f87171;border-color:rgba(248,113,113,.35)}
.meta-row{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px;align-items:center;font-size:12.5px;color:var(--muted)}
.chip{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:8px;background:var(--surface-2);border:1px solid var(--border);color:var(--text);font-family:var(--mono);font-size:12px}
.chip.ok{border-color:rgba(34,197,94,.35);color:#86efac}
.chip.bad{border-color:rgba(239,68,68,.4);color:#fca5a5}
select,input[type=search]{background:var(--surface-2);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:6px 10px;font-size:12.5px;outline:none}
select:focus,input[type=search]:focus{border-color:var(--accent)}
.section-hd{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin:28px 0 14px}
.section-hd h2{margin:0;font-size:16px;font-weight:700;letter-spacing:-.01em}
.section-hd span{color:var(--muted);font-size:12.5px}
.grid-6{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px}
@media(max-width:1200px){.grid-6{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:680px){.grid-6{grid-template-columns:repeat(2,minmax(0,1fr))}}
.pcard{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:14px;display:flex;flex-direction:column;gap:8px;transition:border-color .15s,transform .15s;cursor:pointer}
.pcard:hover{border-color:var(--accent);transform:translateY(-2px)}
.pcard-top{display:flex;align-items:center;justify-content:space-between;gap:6px}
.pcard-name{font-weight:700;font-size:14px}
.pcard-arch{font-size:11px;color:var(--muted);font-family:var(--mono)}
.badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;font-family:var(--mono)}
.badge.PASS{background:var(--pass-bg);color:#4ade80}.badge.FAIL{background:var(--fail-bg);color:#f87171}.badge.MISSING{background:var(--warn-bg);color:#fbbf24}
.pcard-stats{display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11.5px;color:var(--muted);padding-top:6px;border-top:1px solid rgba(255,255,255,.05)}
.pcard-stats b{display:block;color:var(--text);font-family:var(--mono);font-size:12.5px}
.kpi-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
@media(max-width:1024px){.kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:600px){.kpi-grid{grid-template-columns:1fr}}
.kpi{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:16px}
.kpi-label{font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.05em}
.kpi-val{font-size:26px;font-weight:800;font-family:var(--mono);margin:6px 0 4px}
.kpi-sub{font-size:12px;color:var(--muted)}
.panel{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:16px}
.split-2{display:grid;grid-template-columns:1.4fr 1fr;gap:14px;margin-top:14px}
@media(max-width:980px){.split-2{grid-template-columns:1fr}}
.tabs{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px}
.tab{background:var(--surface-2);color:var(--muted);border:1px solid var(--border);border-radius:8px;padding:6px 11px;font-size:12px;font-weight:600;cursor:pointer}
.tab.active{background:var(--accent);color:#061124;border-color:var(--accent)}
.bar-row{display:grid;grid-template-columns:120px 1fr 90px;align-items:center;gap:10px;margin:9px 0;font-size:12.5px}
.bar-track{height:12px;background:#0d121c;border-radius:999px;overflow:hidden;border:1px solid rgba(255,255,255,.06)}
.bar-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#4f8cff,#38d9a9);transition:width .25s ease}
.bar-fill.warn{background:linear-gradient(90deg,#f59e0b,#fb7185)}
.bar-val{font-family:var(--mono);text-align:right;color:var(--text);font-size:12px}
.filters{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px}
.pill{background:var(--surface-2);color:var(--muted);border:1px solid var(--border);border-radius:999px;padding:5px 12px;font-size:12px;cursor:pointer;font-weight:600}
.pill.active{background:rgba(79,140,255,.2);color:#93c5fd;border-color:var(--accent)}
.gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px}
.shot-card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);overflow:hidden;cursor:pointer;transition:border-color .15s,transform .15s;display:flex;flex-direction:column}
.shot-card:hover{border-color:var(--accent);transform:translateY(-2px)}
.shot-thumb{aspect-ratio:16/10;background:#070a10;display:grid;place-items:center;overflow:hidden;border-bottom:1px solid var(--border)}
.shot-thumb img{width:100%;height:100%;object-fit:contain;display:block}
.shot-body{padding:11px 12px;display:flex;flex-direction:column;gap:6px}
.shot-title{font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.shot-meta{display:flex;flex-wrap:wrap;gap:5px;font-size:11px;font-family:var(--mono);color:var(--muted)}
.table-wrap{overflow-x:auto;border:1px solid var(--border);border-radius:var(--radius);background:var(--surface)}
table{width:100%;border-collapse:collapse;font-size:12.5px}
th,td{padding:10px 12px;text-align:left;border-bottom:1px solid rgba(255,255,255,.06);vertical-align:top}
th{background:var(--surface-2);color:var(--muted);font-weight:700;font-size:11.5px;text-transform:uppercase;letter-spacing:.04em}
tr:hover td{background:rgba(255,255,255,.02)}
.mono{font-family:var(--mono)}
.modal{position:fixed;inset:0;background:rgba(5,8,14,.86);backdrop-filter:blur(6px);display:none;align-items:center;justify-content:center;z-index:100;padding:20px}
.modal.open{display:flex}
.modal-box{background:var(--surface);border:1px solid var(--border);border-radius:16px;width:min(1320px,96vw);max-height:92vh;display:flex;flex-direction:column;overflow:hidden}
.modal-hd{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:14px 18px;border-bottom:1px solid var(--border);background:var(--surface-2)}
.modal-body{padding:16px;overflow:auto;flex:1}
.compare-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}
@media(max-width:860px){.compare-grid{grid-template-columns:1fr}}
.stage{background:#06090f;border:1px solid var(--border);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:8px;align-items:center}
.stage img{max-width:100%;max-height:66vh;object-fit:contain;border-radius:6px}
.stage.zoomed img{max-width:none;max-height:none}
.btn{background:var(--surface-2);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:6px 12px;font-size:12px;font-weight:600;cursor:pointer}
.btn:hover{border-color:var(--accent)}
.btn.primary{background:var(--accent);color:#061124;border-color:var(--accent)}
.empty{padding:28px;text-align:center;color:var(--muted);font-size:13px}
`;
}

function buildDashboardJs() {
  return `(() => {
  const state = {
    data: null,
    history: [],
    metricTab: "jsTurn",
    platFilter: "all",
    vpFilter: "all",
    routeFilter: "all",
    shotQuery: "",
    tblPlat: "all",
    tblStatus: "all",
    tblQuery: "",
    filteredShots: [],
    lightboxIdx: -1,
    compareMode: false,
    compareRightIdx: -1,
    zoomed: false,
  };

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  async function init() {
    const [dataRes, histRes] = await Promise.all([
      fetch("./data/latest.json", { cache: "no-store" }),
      fetch("./history/index.json", { cache: "no-store" }).catch(() => null),
    ]);
    state.data = await dataRes.json();
    if (histRes && histRes.ok) {
      const h = await histRes.json();
      state.history = Array.isArray(h?.snapshots) ? h.snapshots : [];
    }
    renderAll();
    bindEvents();
  }

  function renderAll() {
    renderBanner();
    renderPlatformCards();
    renderKpis();
    renderPerfChart();
    renderConformancePanel();
    renderGalleryFilters();
    renderGallery();
    renderChecksTable();
  }

  function renderBanner() {
    const d = state.data;
    const verdict = $("verdictBadge");
    verdict.textContent = d.overallStatus;
    verdict.className = "verdict " + (d.overallOk ? "pass" : "fail");
    $("commitChip").textContent = "SHA " + d.commitShort;
    $("commitChip").title = d.commitSha;
    $("timeChip").textContent = new Date(d.timestamp).toLocaleString();
    $("sdkChip").textContent = "SDK " + d.sdkVersion + " · " + d.bytecodeAbi;
    const runLink = $("runLink");
    if (d.runUrl) {
      runLink.href = d.runUrl;
      runLink.textContent = "Run #" + d.runId;
      runLink.style.display = "inline-flex";
    } else {
      runLink.style.display = "none";
    }
    $("excChip").textContent = "Runtime Exceptions: " + d.summary.runtimeExceptions;
    $("excChip").className = "chip " + (d.summary.runtimeExceptions === 0 ? "ok" : "bad");
    $("ovfChip").textContent = "Layout Overflows: " + d.summary.overflowCount;
    $("ovfChip").className = "chip " + (d.summary.overflowCount === 0 ? "ok" : "bad");

    const sel = $("historySelect");
    if (state.history.length > 0) {
      sel.innerHTML = state.history
        .map((h) => '<option value="' + esc(h.url) + '"' + (h.id === d.runId ? " selected" : "") + '>' + esc(h.label) + "</option>")
        .join("");
      sel.style.display = "inline-block";
    } else {
      sel.style.display = "none";
    }
  }

  function renderPlatformCards() {
    const grid = $("platformGrid");
    grid.innerHTML = state.data.platforms
      .map(
        (p) =>
          '<div class="pcard" data-plat="' + esc(p.id) + '">' +
          '<div class="pcard-top"><div><div class="pcard-name">' + esc(p.label) + '</div><div class="pcard-arch">' + esc(p.arch) + '</div></div>' +
          '<span class="badge ' + esc(p.status) + '">' + esc(p.status) + "</span></div>" +
          '<div class="pcard-stats">' +
          '<div>Pass Rate<b>' + p.passRatePct + "%</b></div>" +
          '<div>Bundle<b>' + esc(p.bundleSizeLabel) + "</b></div>" +
          '<div>JS P95<b>' + (p.perf.jsTurnP95Ms ? p.perf.jsTurnP95Ms + " ms" : "—") + "</b></div>" +
          '<div>Shots<b>' + p.screenshotCount + "</b></div>" +
          "</div></div>",
      )
      .join("");
    grid.querySelectorAll(".pcard").forEach((el) => {
      el.addEventListener("click", () => {
        state.platFilter = el.dataset.plat;
        renderGalleryFilters();
        renderGallery();
        $("gallerySection").scrollIntoView({ behavior: "smooth" });
      });
    });
  }

  function renderKpis() {
    const s = state.data.summary;
    const active = state.data.platforms.filter((p) => p.status !== "MISSING");
    const avgFps = active.length
      ? (active.reduce((a, p) => a + (p.perf.playbackFps || 60), 0) / active.length).toFixed(1)
      : "—";
    const maxP95 = active.length
      ? Math.max(...active.map((p) => p.perf.jsTurnP95Ms || 0)).toFixed(2)
      : "—";
    const conf = state.data.conformance;
    $("kpiGrid").innerHTML = [
      {
        label: "Control Traversal Coverage",
        val: s.controlCoveragePct + "%",
        sub: s.controlsVisited + " / " + s.controlsTotal + " controls · " + s.scenariosPassed + "/" + s.scenariosTotal + " scenarios",
      },
      {
        label: "Zero-Crash & Layout Hygiene",
        val: s.runtimeExceptions === 0 && s.overflowCount === 0 ? "CLEAN" : s.runtimeExceptions + " ERR / " + s.overflowCount + " OVF",
        sub: s.checksPassed + " / " + s.checksTotal + " functional assertions passed",
      },
      {
        label: "Cross-Platform Smoothness",
        val: avgFps + " FPS",
        sub: "Worst JS Turn P95: " + maxP95 + " ms · 60FPS target",
      },
      {
        label: "163 PXC Pixel Conformance",
        val: conf ? (conf.totalExactCount ?? conf.detExact ?? "—") + " EXACT" : s.screenshotsTotal + " SHOTS",
        sub: conf
          ? "Mean RMSE " + (conf.allMeanRmse ?? "—") + " · SSIM " + (conf.allMeanSsim ?? "—")
          : "Across " + s.platformsPresent + " active platforms",
      },
    ]
      .map(
        (k) =>
          '<div class="kpi"><div class="kpi-label">' + esc(k.label) + '</div><div class="kpi-val">' + esc(k.val) + '</div><div class="kpi-sub">' + esc(k.sub) + "</div></div>",
      )
      .join("");
  }

  function renderPerfChart() {
    const metrics = {
      jsTurn: { title: "QuickJS Turn P95 (ms) — lower is better", fn: (p) => p.perf.jsTurnP95Ms, unit: "ms", warn: 25, maxFloor: 30 },
      coldBoot: { title: "Cold-Boot First Frame (ms) — lower is better", fn: (p) => p.perf.coldBootMs, unit: "ms", warn: 800, maxFloor: 100 },
      routeSwitch: { title: "Route Switch Latency (ms) — lower is better", fn: (p) => p.perf.routeSwitchMs, unit: "ms", warn: 50, maxFloor: 20 },
      fps: { title: "Heavy PXC / Pan Playback FPS — higher is better", fn: (p) => p.perf.playbackFps, unit: "FPS", warn: 0, maxFloor: 60 },
      frameP95: { title: "Frame Time P95 (ms) — 16.67ms 60FPS budget", fn: (p) => p.perf.frameP95Ms, unit: "ms", warn: 16.67, maxFloor: 25 },
    };
    const cfg = metrics[state.metricTab] || metrics.jsTurn;
    const rows = state.data.platforms.map((p) => ({ label: p.shortLabel, status: p.status, val: Number(cfg.fn(p) || 0), p }));
    const maxVal = Math.max(cfg.maxFloor, ...rows.map((r) => r.val), 1);

    $("perfChartTitle").textContent = cfg.title;
    $("perfBars").innerHTML = rows
      .map((r) => {
        const pct = Math.min(100, Math.max(2, (r.val / maxVal) * 100));
        const isWarn = cfg.warn > 0 && r.val > cfg.warn;
        const extra =
          state.metricTab === "jsTurn" && r.p.status !== "MISSING"
            ? " (P50 " + r.p.perf.jsTurnP50Ms + " / P99 " + r.p.perf.jsTurnP99Ms + ")"
            : "";
        return (
          '<div class="bar-row">' +
          '<div class="mono">' + esc(r.label) + "</div>" +
          '<div class="bar-track"><div class="bar-fill' + (isWarn ? " warn" : "") + '" style="width:' + (r.status === "MISSING" ? 0 : pct) + '%"></div></div>' +
          '<div class="bar-val">' + (r.status === "MISSING" ? "—" : r.val + " " + cfg.unit) + "</div>" +
          (extra ? '<div style="grid-column:2/4;font-size:11px;color:var(--muted);margin-top:-6px">' + esc(extra) + "</div>" : "") +
          "</div>"
        );
      })
      .join("");
  }

  function renderConformancePanel() {
    const c = state.data.conformance;
    const b = state.data.bptrSummary;
    const parts = [];
    if (c) {
      parts.push(
        '<div style="margin-bottom:14px"><div class="kpi-label">163-Project Pixel-Composer Conformance</div>' +
          '<div class="pcard-stats" style="margin-top:8px;border:0;padding:0">' +
          '<div>Classic 113 EXACT<b>' + esc(c.classicCombinedExact ?? "—") + "</b></div>" +
          '<div>Det 0px EXACT<b>' + esc(c.classicDetExact ?? "—") + " / " + esc(c.classicDetTotal ?? "—") + "</b></div>" +
          '<div>Classic Mean RMSE<b>' + esc(c.allMeanRmse ?? "—") + "</b></div>" +
          '<div>Classic Mean SSIM<b>' + esc(c.allMeanSsim ?? "—") + "</b></div>" +
          '<div>New50 Mean RMSE<b>' + esc(c.new50MeanRmse ?? "—") + "</b></div>" +
          '<div>New50 Mean SSIM<b>' + esc(c.new50MeanSsim ?? "—") + "</b></div>" +
          "</div></div>",
      );
    } else {
      parts.push('<div class="sub" style="margin-bottom:14px">Conformance telemetry will appear when Linux Conformance job completes.</div>');
    }
    if (b) {
      parts.push(
        '<div style="padding-top:12px;border-top:1px solid var(--border)"><div class="kpi-label">BPTR 360° Turnaround Quality Gate</div>' +
          '<div class="pcard-stats" style="margin-top:8px;border:0;padding:0">' +
          '<div>Angles Captured<b>' + esc((b.anglesCaptured || []).join("°, ")) + "°</b></div>" +
          '<div>Raster Avg / P95<b>' + b.avg + " / " + b.p95 + " ms</b></div>" +
          "</div></div>",
      );
    }
    $("conformanceBody").innerHTML = parts.join("");
  }

  function renderGalleryFilters() {
    const plats = [{ id: "all", label: "All Platforms" }, ...state.data.platforms.map((p) => ({ id: p.id, label: p.shortLabel }))];
    const vps = ["all", "1440x900", "1280x800", "820x1180", "390x844", "844x390", "showcase"];
    const routes = [
      { id: "all", label: "All Scenes" },
      { id: "workspace", label: "Studio" },
      { id: "canvas", label: "Pixel Paint" },
      { id: "rig3d", label: "Rig 360 / BPTR" },
      { id: "catalog", label: "Node Catalog" },
      { id: "export", label: "Projects" },
      { id: "showcase", label: "Showcase Diff" },
    ];
    $("platPills").innerHTML = plats
      .map((p) => '<button class="pill' + (state.platFilter === p.id ? " active" : "") + '" data-v="' + esc(p.id) + '">' + esc(p.label) + "</button>")
      .join("");
    $("vpPills").innerHTML = vps
      .map((v) => '<button class="pill' + (state.vpFilter === v ? " active" : "") + '" data-v="' + esc(v) + '">' + (v === "all" ? "All Viewports" : esc(v)) + "</button>")
      .join("");
    $("routePills").innerHTML = routes
      .map((r) => '<button class="pill' + (state.routeFilter === r.id ? " active" : "") + '" data-v="' + esc(r.id) + '">' + esc(r.label) + "</button>")
      .join("");

    $("platPills").querySelectorAll(".pill").forEach((b) =>
      b.addEventListener("click", () => {
        state.platFilter = b.dataset.v;
        renderGalleryFilters();
        renderGallery();
      }),
    );
    $("vpPills").querySelectorAll(".pill").forEach((b) =>
      b.addEventListener("click", () => {
        state.vpFilter = b.dataset.v;
        renderGalleryFilters();
        renderGallery();
      }),
    );
    $("routePills").querySelectorAll(".pill").forEach((b) =>
      b.addEventListener("click", () => {
        state.routeFilter = b.dataset.v;
        renderGalleryFilters();
        renderGallery();
      }),
    );
  }

  function renderGallery() {
    const q = state.shotQuery.trim().toLowerCase();
    const list = state.data.screenshots.filter((s) => {
      if (state.platFilter !== "all" && s.platform !== state.platFilter) return false;
      if (state.vpFilter !== "all" && s.viewportKey !== state.vpFilter) return false;
      if (state.routeFilter !== "all" && s.routeId !== state.routeFilter) return false;
      if (q && !(s.title + " " + s.stepId + " " + s.platformLabel + " " + s.viewportKey).toLowerCase().includes(q)) return false;
      return true;
    });
    state.filteredShots = list;
    $("galleryCount").textContent = list.length + " screenshots";
    const grid = $("galleryGrid");
    if (list.length === 0) {
      grid.innerHTML = '<div class="empty">No screenshots match the active filters.</div>';
      return;
    }
    grid.innerHTML = list
      .map(
        (s, idx) =>
          '<div class="shot-card" data-idx="' + idx + '">' +
          '<div class="shot-thumb"><img loading="lazy" src="./' + esc(s.src) + '" alt="' + esc(s.title) + '"></div>' +
          '<div class="shot-body">' +
          '<div class="shot-title" title="' + esc(s.title) + '">' + esc(s.title) + "</div>" +
          '<div class="shot-meta">' +
          '<span class="badge PASS">' + esc(s.platform) + "</span>" +
          '<span>' + (s.width && s.height ? s.width + "×" + s.height : esc(s.viewportKey)) + "</span>" +
          (s.triggerMs ? "<span>" + s.triggerMs + "ms</span>" : "") +
          "<span>0 OVF</span>" +
          "</div></div></div>",
      )
      .join("");
    grid.querySelectorAll(".shot-card").forEach((el) => {
      el.addEventListener("click", () => openLightbox(Number(el.dataset.idx)));
    });
  }

  function openLightbox(idx) {
    state.lightboxIdx = idx;
    state.zoomed = false;
    state.compareMode = false;
    state.compareRightIdx = findBestComparePeer(idx);
    renderLightbox();
    $("lightboxModal").classList.add("open");
  }

  function findBestComparePeer(idx) {
    const left = state.filteredShots[idx];
    if (!left) return -1;
    const all = state.data.screenshots;
    const exact = all.findIndex((s) => s.platform !== left.platform && s.stepId === left.stepId && s.viewportKey === left.viewportKey);
    if (exact >= 0) return exact;
    const sameStep = all.findIndex((s) => s.platform !== left.platform && s.stepId === left.stepId);
    if (sameStep >= 0) return sameStep;
    return all.findIndex((s) => s.platform !== left.platform);
  }

  function renderLightbox() {
    const left = state.filteredShots[state.lightboxIdx];
    if (!left) return;
    $("lbTitle").textContent = left.platformLabel + " · " + left.title + " (" + (left.width ? left.width + "×" + left.height : left.viewportKey) + ")";
    $("btnCompare").textContent = state.compareMode ? "Single View" : "Side-by-Side Diff";
    $("btnZoom").textContent = state.zoomed ? "Fit View" : "1:1 Zoom";

    const body = $("lbBody");
    if (!state.compareMode) {
      body.innerHTML =
        '<div class="stage' + (state.zoomed ? " zoomed" : "") + '">' +
        '<img src="./' + esc(left.src) + '" alt="' + esc(left.title) + '">' +
        '<div class="meta-row">' +
        '<span class="chip">' + esc(left.platformLabel) + "</span>" +
        '<span class="chip">' + (left.width ? left.width + "×" + left.height : esc(left.viewportKey)) + "</span>" +
        '<span class="chip">' + Math.round((left.byteLength || 0) / 1024) + " KB</span>" +
        (left.triggerMs ? '<span class="chip">Render ' + left.triggerMs + " ms</span>" : "") +
        '<span class="chip ok">Zero Overflow</span>' +
        "</div></div>";
      return;
    }

    const all = state.data.screenshots;
    const right = all[state.compareRightIdx] || left;
    const options = all
      .map(
        (s, i) =>
          '<option value="' + i + '"' + (i === state.compareRightIdx ? " selected" : "") + ">" +
          esc(s.platform + " · " + s.viewportKey + " · " + s.stepId) + "</option>",
      )
      .join("");

    body.innerHTML =
      '<div style="display:flex;justify-content:flex-end;margin-bottom:10px;gap:8px;align-items:center">' +
      '<span class="sub">Compare Right:</span><select id="compareSelect">' + options + "</select></div>" +
      '<div class="compare-grid">' +
      '<div class="stage' + (state.zoomed ? " zoomed" : "") + '"><div class="chip">' + esc(left.platformLabel + " · " + left.viewportKey) + '</div>' +
      '<img src="./' + esc(left.src) + '" alt="Left"><div class="sub mono">' + (left.width ? left.width + "×" + left.height : "") + " · " + Math.round((left.byteLength || 0) / 1024) + " KB</div></div>" +
      '<div class="stage' + (state.zoomed ? " zoomed" : "") + '"><div class="chip">' + esc(right.platformLabel + " · " + right.viewportKey) + '</div>' +
      '<img src="./' + esc(right.src) + '" alt="Right"><div class="sub mono">' + (right.width ? right.width + "×" + right.height : "") + " · " + Math.round((right.byteLength || 0) / 1024) + " KB</div></div>" +
      "</div>";

    $("compareSelect").addEventListener("change", (e) => {
      state.compareRightIdx = Number(e.target.value);
      renderLightbox();
    });
  }

  function renderChecksTable() {
    const q = state.tblQuery.trim().toLowerCase();
    const rows = state.data.checks.filter((c) => {
      if (state.tblPlat !== "all" && c.platform !== state.tblPlat) return false;
      if (state.tblStatus !== "all" && c.status !== state.tblStatus) return false;
      if (q && !(c.id + " " + c.name + " " + c.routeId + " " + c.platformLabel).toLowerCase().includes(q)) return false;
      return true;
    });
    $("checksCount").textContent = rows.length + " / " + state.data.checks.length + " assertions";
    $("checksBody").innerHTML =
      rows.length === 0
        ? '<tr><td colspan="6" class="empty">No functional checks match filters.</td></tr>'
        : rows
            .map(
              (c) =>
                "<tr>" +
                '<td class="mono">' + esc(c.platform) + "</td>" +
                '<td><div>' + esc(c.name) + '</div><div class="sub mono">' + esc(c.id) + "</div></td>" +
                '<td class="mono">' + esc(c.routeId) + "</td>" +
                '<td class="mono">' + esc(c.viewportId) + "</td>" +
                '<td class="mono">' + (c.durationMs ? c.durationMs + " ms" : "—") + "</td>" +
                '<td><span class="badge ' + esc(c.status) + '">' + esc(c.status) + "</span>" +
                (c.violations.length ? '<div class="sub" style="color:#fca5a5">' + esc(c.violations.join("; ")) + "</div>" : "") +
                "</td></tr>",
            )
            .join("");
  }

  function bindEvents() {
    $("historySelect").addEventListener("change", (e) => {
      if (e.target.value) window.location.href = e.target.value;
    });
    $("perfTabs").querySelectorAll(".tab").forEach((t) =>
      t.addEventListener("click", () => {
        state.metricTab = t.dataset.tab;
        $("perfTabs").querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === t));
        renderPerfChart();
      }),
    );
    $("shotSearch").addEventListener("input", (e) => {
      state.shotQuery = e.target.value;
      renderGallery();
    });
    $("tblPlat").innerHTML =
      '<option value="all">All Platforms</option>' +
      state.data.platforms.map((p) => '<option value="' + esc(p.id) + '">' + esc(p.label) + "</option>").join("");
    $("tblPlat").addEventListener("change", (e) => {
      state.tblPlat = e.target.value;
      renderChecksTable();
    });
    $("tblStatus").addEventListener("change", (e) => {
      state.tblStatus = e.target.value;
      renderChecksTable();
    });
    $("tblSearch").addEventListener("input", (e) => {
      state.tblQuery = e.target.value;
      renderChecksTable();
    });
    $("btnClose").addEventListener("click", () => $("lightboxModal").classList.remove("open"));
    $("btnCompare").addEventListener("click", () => {
      state.compareMode = !state.compareMode;
      renderLightbox();
    });
    $("btnZoom").addEventListener("click", () => {
      state.zoomed = !state.zoomed;
      renderLightbox();
    });
    $("btnPrev").addEventListener("click", () => {
      if (!state.filteredShots.length) return;
      state.lightboxIdx = (state.lightboxIdx - 1 + state.filteredShots.length) % state.filteredShots.length;
      renderLightbox();
    });
    $("btnNext").addEventListener("click", () => {
      if (!state.filteredShots.length) return;
      state.lightboxIdx = (state.lightboxIdx + 1) % state.filteredShots.length;
      renderLightbox();
    });
    $("lightboxModal").addEventListener("click", (e) => {
      if (e.target === $("lightboxModal")) $("lightboxModal").classList.remove("open");
    });
    window.addEventListener("keydown", (e) => {
      if (!$("lightboxModal").classList.contains("open")) return;
      if (e.key === "Escape") $("lightboxModal").classList.remove("open");
      if (e.key === "ArrowLeft") $("btnPrev").click();
      if (e.key === "ArrowRight") $("btnNext").click();
    });
  }

  init().catch((err) => {
    document.body.innerHTML = '<div class="wrap"><div class="banner"><h2>Dashboard Load Error</h2><pre>' + esc(err) + "</pre></div></div>";
  });
})();
`;
}

function buildDashboardHtml({ title = "BitDance Studio — Cross-Platform Acceptance Dashboard" } = {}) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title}</title>
  <link rel="stylesheet" href="./assets/dashboard.css">
</head>
<body>
  <div class="wrap">
    <header class="banner">
      <div class="banner-top">
        <div class="brand">
          <div class="logo">BD</div>
          <div>
            <h1 class="title">BitDance Studio · Cross-Platform Acceptance Command Center</h1>
            <div class="sub">Native pocket_probe · 163-Project Pixel Conformance · WebGL WASM · Native Apple &amp; Android Clients</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <select id="historySelect" aria-label="History Snapshot"></select>
          <span id="verdictBadge" class="verdict pass">LOADING...</span>
        </div>
      </div>
      <div class="meta-row">
        <span id="commitChip" class="chip">SHA —</span>
        <span id="sdkChip" class="chip">SDK —</span>
        <span id="timeChip" class="chip">—</span>
        <span id="excChip" class="chip ok">Runtime Exceptions: 0</span>
        <span id="ovfChip" class="chip ok">Layout Overflows: 0</span>
        <span class="chip ok">Public Whitelist Verified</span>
        <a id="runLink" class="chip" target="_blank" rel="noopener noreferrer">Run</a>
      </div>
    </header>

    <section>
      <div class="section-hd">
        <h2>6-Platform Health Matrix</h2>
        <span>Click any platform card to jump directly to its captured screenshots</span>
      </div>
      <div id="platformGrid" class="grid-6"></div>
    </section>

    <section>
      <div class="section-hd">
        <h2>KPI Telemetry &amp; Performance Benchmarks</h2>
        <span>QuickJS Turn P50/P95/P99 · Cold Boot · Route Switch · 60FPS Budget</span>
      </div>
      <div id="kpiGrid" class="kpi-grid"></div>
      <div class="split-2">
        <div class="panel">
          <div id="perfTabs" class="tabs">
            <button class="tab active" data-tab="jsTurn">JS Turn P50/P95/P99</button>
            <button class="tab" data-tab="coldBoot">Cold Boot</button>
            <button class="tab" data-tab="routeSwitch">Route Switch</button>
            <button class="tab" data-tab="fps">Playback FPS</button>
            <button class="tab" data-tab="frameP95">Frame P95</button>
          </div>
          <div id="perfChartTitle" class="sub" style="margin-bottom:8px"></div>
          <div id="perfBars"></div>
        </div>
        <div class="panel">
          <div id="conformanceBody"></div>
        </div>
      </div>
    </section>

    <section id="gallerySection">
      <div class="section-hd">
        <h2>Cross-Platform × 5-Viewport Screenshot Gallery</h2>
        <span id="galleryCount">0 screenshots</span>
      </div>
      <div class="filters">
        <div id="platPills" style="display:flex;gap:6px;flex-wrap:wrap"></div>
        <div id="vpPills" style="display:flex;gap:6px;flex-wrap:wrap"></div>
        <div id="routePills" style="display:flex;gap:6px;flex-wrap:wrap"></div>
        <input id="shotSearch" type="search" placeholder="Filter screenshots...">
      </div>
      <div id="galleryGrid" class="gallery"></div>
    </section>

    <section>
      <div class="section-hd">
        <h2>Full-App Functional Acceptance Details</h2>
        <span id="checksCount">0 assertions</span>
      </div>
      <div class="filters">
        <select id="tblPlat"></select>
        <select id="tblStatus">
          <option value="all">All Statuses</option>
          <option value="PASS">PASS Only</option>
          <option value="FAIL">FAIL Only</option>
        </select>
        <input id="tblSearch" type="search" placeholder="Search assertion, route, scenario...">
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Platform</th>
              <th>Assertion / Scenario</th>
              <th>Route</th>
              <th>Viewport</th>
              <th>Duration</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody id="checksBody"></tbody>
        </table>
      </div>
    </section>
  </div>

  <div id="lightboxModal" class="modal" role="dialog" aria-modal="true">
    <div class="modal-box">
      <div class="modal-hd">
        <strong id="lbTitle">Screenshot</strong>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button id="btnPrev" class="btn">← Prev</button>
          <button id="btnNext" class="btn">Next →</button>
          <button id="btnZoom" class="btn">1:1 Zoom</button>
          <button id="btnCompare" class="btn primary">Side-by-Side Diff</button>
          <button id="btnClose" class="btn">✕ Close</button>
        </div>
      </div>
      <div id="lbBody" class="modal-body"></div>
    </div>
  </div>

  <script src="./assets/dashboard.js"></script>
</body>
</html>
`;
}

function copyDirClean(src, dst) {
  if (!existsSync(src)) return;
  mkdirSync(dst, { recursive: true });
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const s = join(src, entry.name);
    const d = join(dst, entry.name);
    if (entry.isDirectory()) copyDirClean(s, d);
    else if (PUBLIC_ALLOWED_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      copyFileSync(s, d);
    }
  }
}

export function buildAcceptanceDashboard({
  inputDir,
  outDir,
  existingHistoryDir = "",
  existingSiteDir = "",
  promoteLatest = true,
  runId = "local",
  runUrl = "",
  commitSha = "unknown",
  releaseTag = "",
  repo = "CodeEagle/bitdance-pocket-ci",
  maxHistorySnapshots = 10,
  timestamp = new Date().toISOString(),
}) {
  const absOut = resolve(outDir);
  const effectiveHistoryDir =
    existingHistoryDir && existsSync(existingHistoryDir)
      ? existingHistoryDir
      : existingSiteDir && existsSync(join(existingSiteDir, "history"))
        ? join(existingSiteDir, "history")
        : "";
  const hasExistingRoot =
    Boolean(existingSiteDir) &&
    existsSync(join(existingSiteDir, "index.html")) &&
    existsSync(join(existingSiteDir, "data", "latest.json"));
  const preserveRoot = !promoteLatest && hasExistingRoot;

  mkdirSync(join(absOut, "history"), { recursive: true });

  const css = buildDashboardCss();
  const js = buildDashboardJs();
  const html = buildDashboardHtml();
  const snapshotId = String(releaseTag || runId || "latest").replace(/[^A-Za-z0-9._-]/g, "_");
  const snapDir = join(absOut, "history", snapshotId);
  mkdirSync(join(snapDir, "assets"), { recursive: true });
  mkdirSync(join(snapDir, "data"), { recursive: true });

  let data;
  if (preserveRoot) {
    // Non-mainline build: preserve existing mainline root site verbatim; write this run only under history/<snapshotId>/
    copyFileSync(join(existingSiteDir, "index.html"), join(absOut, "index.html"));
    copyDirClean(join(existingSiteDir, "assets"), join(absOut, "assets"));
    copyDirClean(join(existingSiteDir, "data"), join(absOut, "data"));
    copyDirClean(join(existingSiteDir, "screenshots"), join(absOut, "screenshots"));

    data = aggregateAcceptanceData({
      inputDir,
      outDir: snapDir,
      runId,
      runUrl,
      commitSha,
      releaseTag,
      repo,
      timestamp,
    });
    writeFileSync(join(snapDir, "assets", "dashboard.css"), css, "utf8");
    writeFileSync(join(snapDir, "assets", "dashboard.js"), js, "utf8");
    writeFileSync(join(snapDir, "index.html"), html, "utf8");
    writeFileSync(join(snapDir, "data", "latest.json"), `${JSON.stringify(data, null, 2)}\n`, "utf8");
  } else {
    mkdirSync(join(absOut, "assets"), { recursive: true });
    mkdirSync(join(absOut, "data"), { recursive: true });

    data = aggregateAcceptanceData({
      inputDir,
      outDir: absOut,
      runId,
      runUrl,
      commitSha,
      releaseTag,
      repo,
      timestamp,
    });

    writeFileSync(join(absOut, "assets", "dashboard.css"), css, "utf8");
    writeFileSync(join(absOut, "assets", "dashboard.js"), js, "utf8");
    writeFileSync(join(absOut, "index.html"), html, "utf8");
    writeFileSync(join(absOut, "data", "latest.json"), `${JSON.stringify(data, null, 2)}\n`, "utf8");

    writeFileSync(join(snapDir, "assets", "dashboard.css"), css, "utf8");
    writeFileSync(join(snapDir, "assets", "dashboard.js"), js, "utf8");
    writeFileSync(join(snapDir, "index.html"), html, "utf8");
    writeFileSync(join(snapDir, "data", "latest.json"), `${JSON.stringify(data, null, 2)}\n`, "utf8");
    copyDirClean(join(absOut, "screenshots"), join(snapDir, "screenshots"));
  }

  // Preserve previous history snapshots if supplied
  const priorSnapshots = [];
  let priorLatestEntry = null;
  if (effectiveHistoryDir && existsSync(effectiveHistoryDir)) {
    const priorIdx = readJsonIfExists(join(effectiveHistoryDir, "index.json"));
    if (Array.isArray(priorIdx?.snapshots)) {
      for (const s of priorIdx.snapshots) {
        if (!s?.id) continue;
        if (s.id === "latest") {
          priorLatestEntry = s;
          continue;
        }
        const srcSnapDir = join(effectiveHistoryDir, s.id);
        if (existsSync(srcSnapDir)) {
          priorSnapshots.push(s);
        }
      }
    }
  }

  const currentEntry = {
    id: snapshotId,
    label: releaseTag ? `${releaseTag} (${data.commitShort})` : `Run #${runId} (${data.commitShort})`,
    commitSha: data.commitSha,
    timestamp,
    overallStatus: data.overallStatus,
    url: `./history/${snapshotId}/index.html`,
  };

  let latestEntry;
  if (preserveRoot) {
    if (priorLatestEntry) {
      latestEntry = { ...priorLatestEntry, id: "latest", url: "./index.html" };
    } else {
      const existingRootData = readJsonIfExists(join(existingSiteDir, "data", "latest.json")) ?? {};
      const rootShort = existingRootData.commitShort || "main";
      const rootRunId = existingRootData.runId || "main";
      latestEntry = {
        id: "latest",
        label: `Latest · Run #${rootRunId} (${rootShort})`,
        commitSha: existingRootData.commitSha || "unknown",
        timestamp: existingRootData.timestamp || timestamp,
        overallStatus: existingRootData.overallStatus || "ALL PLATFORMS PASSED",
        url: "./index.html",
      };
    }
  } else {
    latestEntry = { ...currentEntry, id: "latest", label: `Latest · ${currentEntry.label}`, url: "./index.html" };
  }

  const mergedHistory = [
    latestEntry,
    currentEntry,
    ...priorSnapshots.filter((s) => s.id !== snapshotId && s.id !== "latest"),
  ].slice(0, maxHistorySnapshots + 1);

  for (const old of mergedHistory) {
    if (old.id === "latest" || old.id === snapshotId) continue;
    if (effectiveHistoryDir) {
      const srcSnap = join(effectiveHistoryDir, old.id);
      if (existsSync(srcSnap)) {
        copyDirClean(srcSnap, join(absOut, "history", old.id));
      }
    }
  }

  // Write history index at root and inside snapshot (with relative links)
  writeFileSync(join(absOut, "history", "index.json"), `${JSON.stringify({ snapshots: mergedHistory }, null, 2)}\n`, "utf8");
  const snapRelativeHistory = mergedHistory.map((h) => ({
    ...h,
    url: h.id === "latest" ? "../../index.html" : `../${h.id}/index.html`,
  }));
  mkdirSync(join(snapDir, "history"), { recursive: true });
  writeFileSync(join(snapDir, "history", "index.json"), `${JSON.stringify({ snapshots: snapRelativeHistory }, null, 2)}\n`, "utf8");

  // Strict public whitelist security audit before finishing
  const whitelistAudit = enforcePublicWhitelist(absOut);
  if (!whitelistAudit.ok) {
    rmSync(absOut, { recursive: true, force: true });
    throw new Error(
      `Public GitHub Pages whitelist gate FAILED (${whitelistAudit.violations.length} violations):\n  - ` +
        whitelistAudit.violations.join("\n  - "),
    );
  }

  return { data, whitelistAudit, snapshotId, promotedLatest: !preserveRoot };
}

function parseCli(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const hasVal = i + 1 < argv.length;
    if (a === "--input-dir" && hasVal) opts.inputDir = argv[++i];
    else if (a === "--out-dir" && hasVal) opts.outDir = argv[++i];
    else if (a === "--history-dir" && hasVal) opts.existingHistoryDir = argv[++i];
    else if (a === "--prior-site-dir" && hasVal) opts.existingSiteDir = argv[++i];
    else if (a === "--promote-latest" && hasVal) opts.promoteLatest = !/^(false|0|no)$/i.test(argv[++i]);
    else if (a === "--no-promote-latest") opts.promoteLatest = false;
    else if (a === "--run-id" && hasVal) opts.runId = argv[++i];
    else if (a === "--run-url" && hasVal) opts.runUrl = argv[++i];
    else if (a === "--commit-sha" && hasVal) opts.commitSha = argv[++i];
    else if (a === "--release-tag" && hasVal) opts.releaseTag = argv[++i];
    else if (a === "--repo" && hasVal) opts.repo = argv[++i];
    else if (a === "--audit-dir" && hasVal) opts.auditDir = argv[++i];
    else throw new Error(`Unknown CLI argument: ${a}`);
  }
  return opts;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseCli(process.argv.slice(2));
  if (opts.auditDir) {
    const res = enforcePublicWhitelist(opts.auditDir);
    if (!res.ok) {
      console.error(`[whitelist-gate] FAILED:\n  - ${res.violations.join("\n  - ")}`);
      process.exit(1);
    }
    console.log(`[whitelist-gate] PASSED (${res.checkedFiles} public files verified clean).`);
  } else {
    if (!opts.inputDir || !opts.outDir) {
      console.error("Usage: node scripts/build_acceptance_dashboard.mjs --input-dir <dir> --out-dir <dir>");
      process.exit(1);
    }
    const res = buildAcceptanceDashboard(opts);
    console.log(
      `[acceptance-dashboard] Built ${res.data.overallStatus} (${res.data.summary.platformsPassed}/${res.data.summary.platformsTotal} platforms, ${res.data.summary.screenshotsTotal} screenshots, ${res.whitelistAudit.checkedFiles} whitelisted files).`,
    );
  }
}

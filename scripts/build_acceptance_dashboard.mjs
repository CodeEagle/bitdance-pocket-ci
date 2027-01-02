#!/usr/bin/env node
/**
 * BitDance Studio — Cross-Platform Acceptance Dashboard Static Site Generator (W96B).
 *
 * Aggregates sanitized acceptance bundles from 6 platforms:
 *   windows-x64 | macos-arm64 | linux-x64 | web-wasm | ios-arm64 | android-arm64
 * Plus all 163 Showcase Animated GIFs (113 Classic + 50 v1.22 New) & Visual Regression Triptychs.
 * Enforces a strict public-repo whitelist gate (.html .css .js .json .png .webp .svg .md .gif)
 * and emits a zero-dependency, dark studio-grade 3-Tab interactive GitHub Pages Dashboard:
 *   - View 1 (Default): Feature × Platform Aligned Matrix (5 Viewports × 6 Canonical Checkpoints)
 *   - View 2: All 163 Showcase GIFs & Pixel Diff Inspection Wall (pixelated zoom + GIF ⇄ Triptych)
 *   - View 3: Performance Benchmarks & 127+ Functional Assertions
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
  new Set([".html", ".css", ".js", ".json", ".png", ".webp", ".svg", ".md", ".gif"]),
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
  { id: "web-wasm", label: "Web WASM", shortLabel: "Web WASM", arch: "Chromium/WebGL", runner: "ubuntu-24.04" },
  { id: "ios-arm64", label: "iOS arm64", shortLabel: "iOS", arch: "arm64 Host", runner: "macos-15" },
  { id: "android-arm64", label: "Android arm64-v8a", shortLabel: "Android", arch: "arm64-v8a APK", runner: "ubuntu-24.04" },
]);

export const CANONICAL_FEATURE_ROWS = Object.freeze([
  { stepId: "route_workspace", index: "01", title: "01 · Studio 节点图与实时预览", routeId: "workspace" },
  { stepId: "route_canvas", index: "02", title: "02 · Pixel Paint 像素画板与工具栏", routeId: "canvas" },
  { stepId: "route_rig3d", index: "03", title: "03 · Rig 360 体积角色工作台", routeId: "rig3d" },
  { stepId: "bptr_360_studio", index: "04", title: "04 · BPTR 2D→3D 46骨骼转身与衣橱", routeId: "rig3d" },
  { stepId: "route_catalog", index: "05", title: "05 · Node Catalog (1011+) 与资产库", routeId: "catalog" },
  { stepId: "route_export", index: "06", title: "06 · Projects & 5引擎零资产导出中心", routeId: "export" },
]);

export const MATRIX_VIEWPORTS = Object.freeze([
  { key: "1440x900", id: "desktop_hd", label: "1440×900 Desktop HD", platforms: ["windows-x64", "macos-arm64", "web-wasm"] },
  { key: "1280x800", id: "desktop", label: "1280×800 Desktop", platforms: ["windows-x64", "macos-arm64", "web-wasm"] },
  { key: "820x1180", id: "tablet", label: "820×1180 Tablet", platforms: ["windows-x64", "macos-arm64", "web-wasm"] },
  { key: "390x844", id: "mobile_portrait", label: "390×844 Mobile Portrait", platforms: ["windows-x64", "macos-arm64", "web-wasm", "ios-arm64", "android-arm64"] },
  { key: "844x390", id: "mobile_landscape", label: "844×390 Mobile Landscape", platforms: ["windows-x64", "macos-arm64", "web-wasm", "ios-arm64", "android-arm64"] },
]);

const CANONICAL_STEP_SET = new Set(CANONICAL_FEATURE_ROWS.map((r) => r.stepId));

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
      if (![".png", ".webp", ".svg", ".gif"].includes(ext)) continue;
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
  if (lower.includes("1440") || lower === "desktop_hd") return "1440x900";
  if (lower.includes("1280") || lower === "desktop") return "1280x800";
  if (lower.includes("820") || lower === "tablet") return "820x1180";
  if (lower.includes("844x390") || lower === "mobile_landscape") return "844x390";
  if (lower.includes("390") || lower === "mobile" || lower === "mobile_portrait") return "390x844";
  if (width && height) return `${width}x${height}`;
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
  copyShowcaseGifs = true,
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
  const showcaseGifs = [];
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

    // Copy screenshots for this platform
    const dstShotRoot = join(absOut, "screenshots", spec.id);
    const srcShotsDir = join(pDir, "screenshots");
    const copiedRelSet = new Set(safeCopyImages(srcShotsDir, dstShotRoot, spec.id));

    // Copy & register all 163 Showcase GIFs + Triptychs (if present on this platform bundle, e.g. linux-x64)
    const srcGifsDir = join(pDir, "showcase-gifs");
    let copiedGifsSet = new Set();
    if (existsSync(srcGifsDir)) {
      if (copyShowcaseGifs) {
        copiedGifsSet = new Set(safeCopyImages(srcGifsDir, join(absOut, "showcase-gifs")));
      } else {
        const walkRel = (dir) => {
          for (const e of readdirSync(dir, { withFileTypes: true })) {
            const full = join(dir, e.name);
            if (e.isDirectory()) walkRel(full);
            else if ([".gif", ".png", ".webp"].includes(extname(e.name).toLowerCase())) {
              copiedGifsSet.add(relative(srcGifsDir, full).replaceAll("\\", "/"));
            }
          }
        };
        walkRel(srcGifsDir);
      }
    }

    if (Array.isArray(report.showcaseGifs) && report.showcaseGifs.length > 0) {
      for (const item of report.showcaseGifs) {
        const rawGif = String(item.gifRelPath || "").replaceAll("\\", "/").replace(/^\/+/, "");
        const gifSub = rawGif.startsWith("showcase-gifs/") ? rawGif.slice("showcase-gifs/".length) : rawGif;
        const gifSrc = copiedGifsSet.has(gifSub) ? `showcase-gifs/${gifSub}` : rawGif.startsWith("showcase-gifs/") ? rawGif : `showcase-gifs/${gifSub}`;

        let triptychSrc = null;
        if (item.triptychRelPath) {
          const rawTrip = String(item.triptychRelPath).replaceAll("\\", "/").replace(/^\/+/, "");
          const tripSub = rawTrip.startsWith("showcase-gifs/") ? rawTrip.slice("showcase-gifs/".length) : rawTrip;
          if (copiedGifsSet.has(tripSub)) {
            triptychSrc = `showcase-gifs/${tripSub}`;
          } else if (rawTrip.startsWith("screenshots/")) {
            triptychSrc = rawTrip;
          }
        }

        let officialSrc = null;
        if (item.officialRelPath) {
          const rawOff = String(item.officialRelPath).replaceAll("\\", "/").replace(/^\/+/, "");
          const offSub = rawOff.startsWith("showcase-gifs/") ? rawOff.slice("showcase-gifs/".length) : rawOff;
          if (copiedGifsSet.has(offSub)) {
            officialSrc = `showcase-gifs/${offSub}`;
          } else if (rawOff.startsWith("showcase-gifs/")) {
            officialSrc = rawOff;
          }
        }

        const canonicalName = String(item.canonicalName || item.title || item.name || "");
        const rawFps = Number(item.rawFps || item.fps || 30);
        const framesTotal = Number(item.framesTotal || 1);
        const framesEvaluated = Number(item.framesEvaluated ?? item.framesExported ?? framesTotal);
        const framesUnique = Number(item.framesUnique ?? item.framesExported ?? 1);
        const expectedDurationSec = Number(
          item.expectedDurationSec ?? (rawFps > 0 ? Number((framesTotal / rawFps).toFixed(3)) : 0),
        );
        const actualDurationSec = Number(item.actualDurationSec ?? expectedDurationSec);
        const durationDeltaSec = Number(
          item.durationDeltaSec ?? Number(Math.abs(actualDurationSec - expectedDurationSec).toFixed(3)),
        );

        showcaseGifs.push({
          id: String(item.id || `${item.packTag || "classic"}/${item.name}`),
          name: String(item.name || ""),
          canonicalName,
          title: canonicalName,
          packTag: String(item.packTag || "classic"),
          gifSrc,
          triptychSrc,
          officialSrc,
          officialKind: item.officialKind ? String(item.officialKind) : null,
          officialIsAnimated: Boolean(item.officialIsAnimated),
          officialFrames: Number(item.officialFrames || 0),
          officialDurationSec: Number(item.officialDurationSec || 0),
          officialWidth: Number(item.officialWidth || 0),
          officialHeight: Number(item.officialHeight || 0),
          officialSource: item.officialSource ? String(item.officialSource) : null,
          width: Number(item.width || 0),
          height: Number(item.height || 0),
          renderedWidth: Number(item.renderedWidth || item.width || 0),
          renderedHeight: Number(item.renderedHeight || item.height || 0),
          framesTotal,
          framesEvaluated,
          framesExported: Number(item.framesExported || 1),
          framesUnique,
          fps: Number(item.fps || rawFps),
          rawFps,
          expectedDurationSec,
          actualDurationSec,
          durationDeltaSec,
          fullDuration: item.fullDuration !== undefined ? Boolean(item.fullDuration) : framesEvaluated >= framesTotal,
          durationAligned: item.durationAligned !== undefined ? Boolean(item.durationAligned) : durationDeltaSec <= 0.025,
          isAnimated: Boolean(item.isAnimated),
          hasTextNode: Boolean(item.hasTextNode),
          hasRandom: Boolean(item.hasRandom),
          oracleUsed: String(item.oracleUsed || "oracleA"),
          exact: Boolean(item.exact),
          rmse: Number(item.rmse ?? 0),
          ssim: Number(item.ssim ?? 1),
          matchRatio: Number(item.matchRatio ?? 1),
          evalMs: Number(item.evalMs ?? 0),
          byteLength: Number(item.byteLength ?? 0),
        });
      }
    }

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
      const stepId = String(shot.stepId || basename(webRel, extname(webRel)));
      allScreenshots.push({
        id: `${spec.id}::${stepId}::${vpNorm}`,
        platform: spec.id,
        platformLabel: spec.label,
        viewportId: String(shot.viewportId || vpNorm),
        viewportKey: vpNorm,
        routeId: routeCat,
        category: String(shot.category || "scenario"),
        stepId,
        title: String(shot.featureTag || stepId),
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
        category: isShowcase ? "showcase" : "diagnostic",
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

  // Build aligned Feature × Platform Matrix (5 Viewports × 6 Canonical Rows × Fixed Platform Columns)
  const featureMatrix = {};
  for (const vp of MATRIX_VIEWPORTS) {
    featureMatrix[vp.key] = {};
    for (const row of CANONICAL_FEATURE_ROWS) {
      featureMatrix[vp.key][row.stepId] = {};
    }
  }
  const diagnosticScreenshots = [];
  for (const shot of allScreenshots) {
    if (
      shot.category !== "diagnostic" &&
      shot.category !== "scenario" &&
      CANONICAL_STEP_SET.has(shot.stepId) &&
      featureMatrix[shot.viewportKey]
    ) {
      featureMatrix[shot.viewportKey][shot.stepId][shot.platform] = shot;
    } else {
      diagnosticScreenshots.push(shot);
    }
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
    schemaVersion: "2.0.0",
    wave: "W96B",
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
      showcaseGifsTotal: showcaseGifs.length,
      showcaseGifsCarriedForward: false,
      showcaseGifsSourceRunId: null,
    },
    matrixSchema: {
      viewports: MATRIX_VIEWPORTS,
      rows: CANONICAL_FEATURE_ROWS,
    },
    featureMatrix,
    diagnosticScreenshots,
    showcaseGifs,
    showcaseGifsFallback: null,
    conformance,
    bptrSummary,
    platforms,
    screenshots: allScreenshots,
    checks: allChecks,
  };
}

export function buildDashboardCss() {
  return `:root{
  color-scheme:dark;
  --bg:#0b0e14;--surface:#121722;--surface-2:#192130;--border:#263146;
  --text:#e8eef9;--muted:#8d9bb5;--accent:#4f8cff;--accent-2:#38d9a9;
  --pass:#22c55e;--pass-bg:rgba(34,197,94,.14);--fail:#ef4444;--fail-bg:rgba(239,68,68,.15);
  --warn:#f59e0b;--warn-bg:rgba(245,158,11,.15);--radius:12px;
  --mono:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;
  --sans:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Inter,sans-serif;
}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(circle at top,#141d2e 0%,var(--bg) 52%);color:var(--text);font-family:var(--sans);line-height:1.45;min-height:100vh}
a{color:#7db0ff;text-decoration:none}
.wrap{max-width:1540px;width:100%;box-sizing:border-box;min-width:0;margin:0 auto;padding:20px 24px 72px;padding:max(20px,env(safe-area-inset-top)) max(24px,env(safe-area-inset-right)) max(72px,env(safe-area-inset-bottom)) max(24px,env(safe-area-inset-left))}
.banner{box-sizing:border-box;max-width:100%;min-width:0;background:linear-gradient(135deg,#151e2e 0%,#101622 65%,#132036 100%);border:1px solid var(--border);border-radius:16px;padding:18px 22px;box-shadow:0 16px 40px rgba(0,0,0,.35)}
.banner-top{box-sizing:border-box;max-width:100%;min-width:0;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px}
.banner-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap;max-width:100%;min-width:0}
.brand{display:flex;align-items:center;gap:12px;min-width:0;max-width:100%}
.brand>div:not(.logo){min-width:0;flex:1}
.logo{width:38px;height:38px;min-width:38px;aspect-ratio:1 / 1;flex:0 0 38px;flex-shrink:0;border-radius:10px;background:linear-gradient(135deg,#4f8cff,#38d9a9);display:grid;place-items:center;font-weight:800;color:#08101c;font-size:15px}
.title{margin:0;font-size:20px;font-weight:700;letter-spacing:-.02em;overflow-wrap:break-word}
.sub{color:var(--muted);font-size:12.5px;margin-top:2px;overflow-wrap:break-word}
.verdict{display:inline-flex;align-items:center;gap:8px;padding:6px 14px;border-radius:999px;font-weight:700;font-size:12.5px;letter-spacing:.03em;border:1px solid transparent;max-width:100%;white-space:normal;text-align:center}
.verdict.pass{background:var(--pass-bg);color:#4ade80;border-color:rgba(74,222,128,.35)}
.verdict.fail{background:var(--fail-bg);color:#f87171;border-color:rgba(248,113,113,.35)}
.meta-row{box-sizing:border-box;max-width:100%;min-width:0;display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;align-items:center;font-size:12px;color:var(--muted)}
.chip{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:8px;background:var(--surface-2);border:1px solid var(--border);color:var(--text);font-family:var(--mono);font-size:11.5px;max-width:100%;box-sizing:border-box;overflow-wrap:anywhere;word-break:break-word;white-space:normal;flex-wrap:wrap}
.chip.ok{border-color:rgba(34,197,94,.35);color:#86efac}
.chip.bad{border-color:rgba(239,68,68,.4);color:#fca5a5}
.chip.accent{border-color:rgba(79,140,255,.45);color:#93c5fd}
.chip.warn{background:var(--warn-bg);border-color:rgba(245,158,11,.42);color:#fcd34d}
a.chip,a.chip:visited,#runLink,#runLink:visited{background-color:rgba(25,33,48,.92);background-image:linear-gradient(135deg,rgba(79,140,255,.20),rgba(56,217,169,.10));border:1px solid rgba(125,176,255,.42);color:#dbeafe;font-weight:600;text-decoration:none;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);transition:background-color .15s,border-color .15s,color .15s}
select,input[type=search]{-webkit-appearance:none;appearance:none;color-scheme:dark;background-color:var(--surface-2);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:7px 11px;font-size:12.5px;max-width:100%;min-width:0}
select{padding-right:32px;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%2393c5fd' d='M2.2 4.1 6 7.9l3.8-3.8 1.1 1.1L6 10.1 1.1 5.2z'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 10px center;background-size:12px 12px;cursor:pointer}
select option{background-color:var(--surface);color:var(--text)}
#historySelect{background-color:rgba(25,33,48,.92);border:1px solid rgba(125,176,255,.38);color:#e8eef9;border-radius:10px;font-family:var(--mono);font-size:12px;font-weight:600;box-shadow:inset 0 1px 0 rgba(255,255,255,.06);transition:background-color .15s,border-color .15s,color .15s}
select:focus,input[type=search]:focus{border-color:var(--accent)}
.nav-tab:focus-visible,.vp-btn:focus-visible,.pill:focus-visible,.btn:focus-visible,.seg-btn:focus-visible,.tab:focus-visible,.gif-sync-btn:focus-visible,select:focus-visible,input[type=search]:focus-visible,input[type=range]:focus-visible,.mcell:focus-visible,.gif-card:focus-visible,.diag-drawer summary:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}

/* Primary 3-Tab Workbench Navigation */
.primary-nav{display:flex;flex-wrap:wrap;gap:8px;margin:18px 0 16px;padding:6px;background:var(--surface);border:1px solid var(--border);border-radius:14px;max-width:100%;min-width:0}
.nav-tab{flex:1;min-width:210px;max-width:100%;display:flex;align-items:center;justify-content:center;gap:8px;padding:11px 16px;border-radius:10px;background:transparent;border:1px solid transparent;color:var(--muted);font-size:13.5px;font-weight:700;cursor:pointer;transition:background-color .15s,border-color .15s,color .15s}
.nav-tab.active{background:linear-gradient(135deg,rgba(79,140,255,.22),rgba(56,217,169,.14));color:#fff;border-color:rgba(79,140,255,.55);box-shadow:0 4px 16px rgba(79,140,255,.16)}
.nav-count{font-family:var(--mono);font-size:11px;padding:2px 7px;border-radius:999px;background:rgba(255,255,255,.08);color:#cbd5e1}
.nav-tab.active .nav-count{background:var(--accent);color:#061124}
.view-pane{display:none}.view-pane.active{display:block}

/* Compact 6-Platform Health Strip */
.plat-strip{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;margin-bottom:16px}
@media(max-width:1180px){.plat-strip{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:640px){.wrap{padding:12px 12px 48px}.banner{padding:14px 14px;border-radius:14px}.title{font-size:17px}.banner-actions{width:100%}#historySelect{width:100%;max-width:100%}.nav-tab{min-width:0;flex:1 1 100%;padding:9px 12px;font-size:12.5px;flex-wrap:wrap}.plat-strip{grid-template-columns:repeat(2,minmax(0,1fr))}.bar-row{grid-template-columns:84px 1fr 72px;gap:8px;font-size:11.5px}.matrix-table th:first-child{width:148px}.gif-grid.compare-mode{grid-template-columns:1fr}.gif-wall-scrubber{flex:1 1 100%;min-width:0}#gifSearch,#tblSearch{flex:1 1 100%;width:100%}}
@media(max-width:640px){.wrap{padding:max(12px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(48px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left))}}
.pcard{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:4px}
.pcard-top{display:flex;align-items:center;justify-content:space-between;gap:6px}
.pcard-name{font-weight:700;font-size:13px}
.pcard-sub{font-size:11px;color:var(--muted);font-family:var(--mono)}
.badge{display:inline-block;padding:2px 7px;border-radius:999px;font-size:10.5px;font-weight:700;font-family:var(--mono)}
.badge.PASS{background:var(--pass-bg);color:#4ade80}.badge.FAIL{background:var(--fail-bg);color:#f87171}.badge.MISSING,.badge.warn{background:var(--warn-bg);color:#fbbf24}
.badge.classic{background:rgba(79,140,255,.18);color:#93c5fd}.badge.new50{background:rgba(56,217,169,.18);color:#5eead4}.badge.w105{background:rgba(168,85,247,.22);color:#d8b4fe}.badge.text{background:rgba(245,158,11,.18);color:#fcd34d}
.badge.parity-exact{background:var(--pass-bg);color:#4ade80;border:1px solid rgba(74,222,128,.35)}
.badge.parity-det{background:rgba(56,189,248,.16);color:#7dd3fc;border:1px solid rgba(56,189,248,.35)}
.badge.parity-stochastic{background:rgba(192,132,252,.16);color:#e9d5ff;border:1px solid rgba(192,132,252,.35)}
.badge.ref-animated{background:rgba(34,197,94,.12);color:#86efac;border:1px solid rgba(34,197,94,.32)}
.badge.ref-static{background:rgba(148,163,184,.14);color:#cbd5e1;border:1px solid rgba(148,163,184,.3)}

/* Viewport Switcher & Aligned Feature × Platform Matrix */
.vp-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px;padding:10px 12px;background:var(--surface);border:1px solid var(--border);border-radius:12px}
.vp-btn{background:var(--surface-2);color:var(--muted);border:1px solid var(--border);border-radius:9px;padding:7px 13px;font-size:12.5px;font-weight:600;cursor:pointer;transition:background-color .15s,border-color .15s,color .15s}
.vp-btn.active{background:var(--accent);color:#061124;border-color:var(--accent)}

.matrix-wrap{border:1px solid var(--border);border-radius:14px;background:var(--surface);overflow-x:auto}
.matrix-table{width:100%;border-collapse:separate;border-spacing:0;table-layout:fixed;min-width:860px}
.matrix-table th{background:var(--surface-2);padding:11px 12px;font-size:12px;font-weight:700;color:var(--text);border-bottom:1px solid var(--border);border-right:1px solid rgba(255,255,255,.05);text-align:center}
.matrix-table th:first-child,.matrix-table td:first-child{position:sticky;left:0;background:var(--surface);z-index:2;box-shadow:2px 0 8px rgba(0,0,0,.35)}
.matrix-table th:first-child{width:220px;text-align:left;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;font-size:11px;background:var(--surface-2);z-index:3}
.matrix-table td{padding:10px;border-bottom:1px solid rgba(255,255,255,.06);border-right:1px solid rgba(255,255,255,.05);vertical-align:top}
.matrix-row-hd{font-weight:700;font-size:13px;color:var(--text);margin-bottom:4px}
.matrix-row-sub{font-size:11px;font-family:var(--mono);color:var(--muted)}
.mcell{background:#090d14;border:1px solid var(--border);border-radius:10px;overflow:hidden;cursor:pointer;transition:border-color .15s,transform .15s}
.mcell-img{aspect-ratio:16/10;background:#06090f;display:grid;place-items:center;overflow:hidden}
.mcell-img.portrait{aspect-ratio:9/15}
.mcell-img img{width:100%;height:100%;object-fit:contain;display:block}
.mcell-ft{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:6px 8px;font-family:var(--mono);font-size:10.5px;color:var(--muted);border-top:1px solid rgba(255,255,255,.05);background:var(--surface-2)}
.mcell-empty{height:120px;display:grid;place-items:center;border:1px dashed var(--border);border-radius:10px;color:var(--muted);font-size:12px;font-family:var(--mono)}

/* Diagnostic Drawer */
.diag-drawer{margin-top:18px;background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:12px 16px}
.diag-drawer summary{cursor:pointer;font-weight:700;font-size:13px;color:var(--muted);user-select:none}
.diag-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(220px,100%),1fr));gap:12px;margin-top:14px}

/* All 163 Showcase GIFs Wall */
.fallback-banner{display:none;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:10px 14px;margin-bottom:12px;border-radius:10px;background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.38);color:#fde68a;font-size:12.5px}
.fallback-banner.visible{display:flex}
.fallback-banner strong{color:#fef08a}
.filters{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px;max-width:100%;min-width:0}
.gif-transport-bar{position:sticky;top:8px;z-index:24;display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 12px;margin-bottom:14px;background:rgba(18,23,34,.88);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border:1px solid var(--border);border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.32);max-width:100%;min-width:0}
.compare-seg{display:inline-flex;flex-wrap:wrap;align-items:center;gap:4px;padding:3px;border-radius:10px;background:#0d121c;border:1px solid var(--border);max-width:100%;min-width:0}
.seg-btn{background:transparent;color:#cbd5e1;border:1px solid transparent;border-radius:7px;padding:5px 10px;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap;transition:background-color .15s,border-color .15s,color .15s}
.seg-btn.active{background:var(--accent);color:#061124;border-color:var(--accent);box-shadow:0 2px 10px rgba(79,140,255,.28)}
.overlay-opacity-ctrl{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:9px;background:var(--surface-2);border:1px solid var(--border);font-size:11.5px;color:#cbd5e1;max-width:100%;min-width:0}
.overlay-opacity-lbl{font-weight:700;white-space:nowrap}
.overlay-opacity-slider{width:96px;max-width:100%;min-width:0;accent-color:var(--accent);cursor:pointer}
.overlay-opacity-val{min-width:34px;text-align:right;font-variant-numeric:tabular-nums;color:#93c5fd;font-weight:700}
.gif-wall-readout{min-width:136px;font-variant-numeric:tabular-nums}
.gif-sticky-count{white-space:nowrap;flex-shrink:0}
.gif-reset-pill{white-space:nowrap;flex-shrink:0}
.gif-reset-pill.has-filters{background:rgba(245,158,11,.18);color:#fcd34d;border-color:rgba(245,158,11,.5)}
.kbd-hints{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;margin-left:auto;font-size:11px;color:var(--muted);font-family:var(--mono)}
.kbd-hints kbd,.nav-kbd{display:inline-block;padding:1px 5px;border-radius:4px;background:var(--surface-2);border:1px solid var(--border);color:var(--text);font-family:var(--mono);font-size:10.5px;line-height:1.3}
.nav-kbd{font-size:10px;background:rgba(255,255,255,.06);border-color:rgba(255,255,255,.12);color:var(--muted)}
.nav-tab.active .nav-kbd{background:rgba(79,140,255,.22);border-color:rgba(79,140,255,.45);color:#cbd5e1}
.pill{background:var(--surface-2);color:var(--muted);border:1px solid var(--border);border-radius:999px;padding:5px 12px;font-size:12px;cursor:pointer;font-weight:600;transition:background-color .15s,border-color .15s,color .15s}
.pill.active{background:rgba(79,140,255,.22);color:#93c5fd;border-color:var(--accent)}
.gif-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(230px,100%),1fr));gap:14px}
.gif-grid.compare-mode{grid-template-columns:repeat(auto-fill,minmax(min(330px,100%),1fr))}
.gif-card{background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;cursor:pointer;transition:border-color .15s,transform .15s;display:flex;flex-direction:column}
.gif-stage{aspect-ratio:4/3;background:repeating-conic-gradient(#181b22 0% 25%,#232732 0% 50%) 50%/16px 16px;display:grid;place-items:center;overflow:hidden;padding:8px;border-bottom:1px solid var(--border)}
.gif-stage-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;padding:6px;background:#0c1018;border-bottom:1px solid var(--border)}
.gif-stage-composite{position:relative;min-width:0;aspect-ratio:4/3;background:repeating-conic-gradient(#181b22 0% 25%,#232732 0% 50%) 50%/16px 16px;border-bottom:1px solid var(--border);display:grid;place-items:center;overflow:hidden;padding:26px 8px 8px}
.gif-pane{position:relative;min-width:0;aspect-ratio:1/1;background:repeating-conic-gradient(#181b22 0% 25%,#232732 0% 50%) 50%/14px 14px;border:1px solid rgba(255,255,255,.06);border-radius:8px;display:grid;place-items:center;overflow:hidden;padding:24px 6px 6px}
.gif-pane-label{position:absolute;top:4px;left:5px;z-index:2;padding:1px 6px;border-radius:999px;font-size:9.5px;font-weight:700;font-family:var(--mono);background:rgba(11,14,20,.88);border:1px solid rgba(255,255,255,.14);color:#cbd5e1;pointer-events:none;max-width:calc(100% - 10px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.gif-pane-label.official-gif{color:#4ade80;border-color:rgba(34,197,94,.45)}
.gif-pane-label.official-static{color:#cbd5e1;border-color:rgba(148,163,184,.35)}
.gif-pane-label.official{color:#fcd34d;border-color:rgba(245,158,11,.4)}
.gif-pane-label.ours{color:#93c5fd;border-color:rgba(79,140,255,.45)}
.gif-pane-label.overlay{color:#7dd3fc;border-color:rgba(56,189,248,.48)}
.gif-pane-label.diff{color:#fca5a5;border-color:rgba(248,113,113,.5)}
.showcase-gif{width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain;image-rendering:pixelated;image-rendering:crisp-edges;display:block}
.gif-body{padding:10px 11px;display:flex;flex-direction:column;gap:6px;min-width:0}
.gif-card-hd{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0}
.gif-title{font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;min-width:0}
.gif-subtitle{font-size:10.5px;font-family:var(--mono);color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.gif-sync-btn{background:var(--surface-2);color:var(--muted);border:1px solid var(--border);border-radius:6px;padding:3px 8px;font-size:11px;font-weight:700;cursor:pointer;line-height:1.2;flex-shrink:0;transition:background-color .15s,border-color .15s,color .15s}
.gif-meta{display:flex;flex-wrap:wrap;gap:5px;font-size:10.5px;font-family:var(--mono);color:var(--muted);align-items:center}
.gif-card-frame{font-variant-numeric:tabular-nums;color:#93c5fd}

/* Performance & Assertions */
.kpi-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:14px}
@media(max-width:1024px){.kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
.kpi{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:15px}
.kpi-label{font-size:11.5px;color:var(--muted);text-transform:uppercase;letter-spacing:.05em}
.kpi-val{font-size:24px;font-weight:800;font-family:var(--mono);margin:6px 0 4px}
.kpi-sub{font-size:12px;color:var(--muted)}
.panel{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:16px}
.split-2{display:grid;grid-template-columns:1.4fr 1fr;gap:14px;margin-bottom:18px}
@media(max-width:980px){.split-2{grid-template-columns:1fr}}
.tabs{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
.tab{background:var(--surface-2);color:var(--muted);border:1px solid var(--border);border-radius:8px;padding:6px 11px;font-size:12px;font-weight:600;cursor:pointer}
.tab.active{background:var(--accent);color:#061124;border-color:var(--accent)}
.bar-row{display:grid;grid-template-columns:110px 1fr 90px;align-items:center;gap:10px;margin:9px 0;font-size:12.5px}
.bar-track{height:12px;background:#0d121c;border-radius:999px;overflow:hidden;border:1px solid rgba(255,255,255,.06)}
.bar-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#4f8cff,#38d9a9)}
.bar-fill.warn{background:linear-gradient(90deg,#f59e0b,#fb7185)}
.bar-val{font-family:var(--mono);text-align:right;font-size:12px}
.table-wrap{overflow-x:auto;border:1px solid var(--border);border-radius:var(--radius);background:var(--surface)}
table.data-tbl{width:100%;border-collapse:collapse;font-size:12.5px}
table.data-tbl th,table.data-tbl td{padding:9px 12px;text-align:left;border-bottom:1px solid rgba(255,255,255,.06);vertical-align:top}
table.data-tbl th{background:var(--surface-2);color:var(--muted);font-weight:700;font-size:11.5px;text-transform:uppercase;letter-spacing:.04em}
.mono{font-family:var(--mono)}

/* Lightbox Modal */
.modal{position:fixed;inset:0;background:rgba(5,8,14,.88);backdrop-filter:blur(6px);display:none;align-items:center;justify-content:center;z-index:100;padding:18px;padding:max(18px,env(safe-area-inset-top)) max(18px,env(safe-area-inset-right)) max(18px,env(safe-area-inset-bottom)) max(18px,env(safe-area-inset-left))}
.modal.open{display:flex}
.modal-box{background:var(--surface);border:1px solid var(--border);border-radius:16px;width:min(1380px,96vw);max-height:92vh;display:flex;flex-direction:column;overflow:hidden}
.modal-hd{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:13px 18px;border-bottom:1px solid var(--border);background:var(--surface-2)}
.modal-body{padding:16px;overflow:auto;flex:1}
.compare-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
@media(max-width:860px){.compare-grid{grid-template-columns:1fr}}
.stage{min-width:0;background:#06090f;border:1px solid var(--border);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:10px;align-items:safe center;overflow:auto}
.stage.checker{background:repeating-conic-gradient(#181b22 0% 25%,#232732 0% 50%) 50%/20px 20px}
.stage img,.stage canvas{max-width:100%;max-height:66vh;object-fit:contain;border-radius:6px}
.stage.zoomed{align-items:flex-start}
.stage.zoomed>*{margin-left:auto;margin-right:auto}
.stage.zoomed img,.stage.zoomed canvas{max-width:none;max-height:none}
.lb-fit-canvas{width:min(420px,100%);height:min(420px,60vh);max-width:100%;max-height:60vh;object-fit:contain;image-rendering:pixelated;image-rendering:crisp-edges;display:block}
.lb-player-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:10px 14px;margin-top:12px;background:var(--surface-2);border:1px solid var(--border);border-radius:10px}
.lb-scrubber{flex:1;min-width:160px;accent-color:var(--accent);cursor:pointer}
.lb-frame-readout{font-family:var(--mono);font-size:12px;color:var(--text);min-width:108px;text-align:right;font-variant-numeric:tabular-nums}
.btn{background:var(--surface-2);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:6px 12px;font-size:12px;font-weight:600;cursor:pointer;transition:background-color .15s,border-color .15s,color .15s}
.btn.primary{background:var(--accent);color:#061124;border-color:var(--accent)}
.empty{padding:28px;text-align:center;color:var(--muted);font-size:13px}

/* Coarse-pointer & Mobile 44px Touch Targets */
@media(pointer:coarse),(max-width:640px){
  .pill,.btn,.vp-btn,.gif-sync-btn{min-height:44px;min-width:44px;display:inline-flex;align-items:center;justify-content:center}
  .seg-btn{min-height:44px;min-width:44px;display:inline-flex;align-items:center;justify-content:center;flex:1 1 auto}
  .compare-seg{width:100%}
  .overlay-opacity-ctrl{width:100%;min-height:44px;justify-content:space-between}
  .overlay-opacity-slider{flex:1;min-height:44px}
  .tab,.nav-tab,select,input[type=search],.lb-scrubber{min-height:44px}
}
@media(pointer:coarse),(max-width:820px){
  .nav-tab,.vp-btn,.pill,.btn,.seg-btn,.gif-sync-btn,select,input[type=search],.lb-scrubber,.overlay-opacity-slider,.tab{min-height:44px}
  .pill,.btn,.vp-btn,.gif-sync-btn{min-width:44px;display:inline-flex;align-items:center;justify-content:center}
  .seg-btn{min-width:44px;display:inline-flex;align-items:center;justify-content:center}
  .kbd-hints,.nav-kbd{display:none}
  .gif-transport-bar{top:max(4px,env(safe-area-inset-top));padding:8px 10px;gap:6px}
}

/* Hover-capable devices only (prevents sticky hover & lift transforms on touch) */
@media(hover:hover){
  a:hover{text-decoration:underline}
  a.chip:hover,#runLink:hover{background-color:rgba(31,44,68,.96);border-color:rgba(125,176,255,.78);color:#ffffff;text-decoration:none}
  #historySelect:hover{background-color:rgba(31,44,68,.96);border-color:rgba(125,176,255,.72)}
  .nav-tab:hover{color:var(--text);background:rgba(255,255,255,.03)}
  .vp-btn:hover{border-color:var(--accent);color:var(--text)}
  .pill:hover{border-color:var(--accent);color:var(--text)}
  .seg-btn:not(.active):hover{color:var(--text);background:rgba(255,255,255,.06);border-color:rgba(79,140,255,.4)}
  .mcell:hover{border-color:var(--accent);transform:translateY(-1px)}
  .gif-card:hover{border-color:var(--accent);transform:translateY(-2px)}
  .gif-sync-btn:hover{color:#fff;border-color:var(--accent);background:rgba(79,140,255,.22)}
  .btn:hover{border-color:var(--accent)}
}

/* Reduced Motion Accessibility */
@media(prefers-reduced-motion:reduce){
  *,*::before,*::after{animation-duration:.01ms !important;animation-iteration-count:1 !important;transition-duration:.01ms !important;scroll-behavior:auto !important}
  .mcell:hover,.gif-card:hover{transform:none !important}
}
`;
}

export function decodeGifBuffer(arrayBuffer) {
  const b = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
  const len = b.length;
  if (len < 14) throw new Error("GIF too short");
  const magic = String.fromCharCode(b[0], b[1], b[2], b[3], b[4], b[5]);
  if (magic !== "GIF87a" && magic !== "GIF89a") throw new Error("Invalid GIF header: " + magic);

  const width = b[6] | (b[7] << 8);
  const height = b[8] | (b[9] << 8);
  const packed = b[10];
  const gctFlag = (packed & 0x80) !== 0;
  const gctSize = gctFlag ? 1 << ((packed & 7) + 1) : 0;
  let pos = 13;
  let gct = null;
  if (gctFlag) {
    gct = b.subarray(pos, pos + gctSize * 3);
    pos += gctSize * 3;
  }

  const canvasBuf = new Uint8ClampedArray(width * height * 4);
  const rawFrames = [];
  let disposal = 0;
  let hasTrans = false;
  let delayCs = 0;
  let transIndex = 0;

  const lzwDecode = (minCodeSize, data, pixelCount) => {
    const out = new Uint8Array(pixelCount);
    const clearCode = 1 << minCodeSize;
    const eoiCode = clearCode + 1;
    const prefix = new Int32Array(4096);
    const suffix = new Uint8Array(4096);
    const stack = new Uint8Array(4096);
    let codeSize = minCodeSize + 1;
    let nextCode = eoiCode + 1;
    let prevCode = -1;
    let firstChar = 0;
    let bitPos = 0;
    let outPos = 0;
    const totalBits = data.length * 8;

    const readCode = () => {
      if (bitPos + codeSize > totalBits) return -1;
      let byteIdx = bitPos >> 3;
      let bitOff = bitPos & 7;
      let val = (data[byteIdx] | ((data[byteIdx + 1] || 0) << 8) | ((data[byteIdx + 2] || 0) << 16)) >> bitOff;
      bitPos += codeSize;
      return val & ((1 << codeSize) - 1);
    };

    while (outPos < pixelCount) {
      const code = readCode();
      if (code < 0 || code === eoiCode) break;
      if (code === clearCode) {
        codeSize = minCodeSize + 1;
        nextCode = eoiCode + 1;
        prevCode = -1;
        continue;
      }
      if (prevCode === -1) {
        if (code < clearCode) {
          out[outPos++] = code;
          firstChar = code;
          prevCode = code;
        }
        continue;
      }
      let cur = code;
      let sp = 0;
      if (cur >= nextCode) {
        stack[sp++] = firstChar;
        cur = prevCode;
      }
      while (cur >= clearCode && sp < 4096) {
        stack[sp++] = suffix[cur];
        cur = prefix[cur];
      }
      firstChar = cur & 0xff;
      stack[sp++] = firstChar;
      while (sp > 0 && outPos < pixelCount) {
        out[outPos++] = stack[--sp];
      }
      if (nextCode < 4096) {
        prefix[nextCode] = prevCode;
        suffix[nextCode] = firstChar;
        nextCode++;
        if (nextCode === (1 << codeSize) && codeSize < 12) codeSize++;
      }
      prevCode = code;
    }
    return out;
  };

  while (pos < len) {
    const intro = b[pos++];
    if (intro === 0x3b) break;
    if (intro === 0x21) {
      if (pos >= len) break;
      const label = b[pos++];
      if (label === 0xf9 && pos + 5 <= len) {
        const bsize = b[pos++];
        const gpacked = b[pos];
        disposal = (gpacked >> 2) & 7;
        hasTrans = (gpacked & 1) !== 0;
        delayCs = b[pos + 1] | (b[pos + 2] << 8);
        transIndex = b[pos + 3];
        pos += bsize;
        while (pos < len) {
          const s = b[pos++];
          if (s === 0) break;
          pos += s;
        }
      } else {
        while (pos < len) {
          const s = b[pos++];
          if (s === 0) break;
          pos += s;
        }
      }
      continue;
    }
    if (intro === 0x2c && pos + 9 <= len) {
      const left = b[pos] | (b[pos + 1] << 8);
      const top = b[pos + 2] | (b[pos + 3] << 8);
      const w = b[pos + 4] | (b[pos + 5] << 8);
      const h = b[pos + 6] | (b[pos + 7] << 8);
      const ipacked = b[pos + 8];
      pos += 9;
      const lctFlag = (ipacked & 0x80) !== 0;
      const interlaced = (ipacked & 0x40) !== 0;
      const lctSize = lctFlag ? 1 << ((ipacked & 7) + 1) : 0;
      let ct = gct;
      if (lctFlag) {
        ct = b.subarray(pos, pos + lctSize * 3);
        pos += lctSize * 3;
      }
      const minCodeSize = b[pos++];
      const chunks = [];
      let totalSub = 0;
      while (pos < len) {
        const s = b[pos++];
        if (s === 0) break;
        const end = Math.min(len, pos + s);
        chunks.push(b.subarray(pos, end));
        totalSub += end - pos;
        pos = end;
      }
      const lzwData = new Uint8Array(totalSub);
      let off = 0;
      for (let i = 0; i < chunks.length; i++) {
        lzwData.set(chunks[i], off);
        off += chunks[i].length;
      }
      const indices = lzwDecode(minCodeSize, lzwData, w * h);
      const prevCanvas = disposal === 3 ? new Uint8ClampedArray(canvasBuf) : null;
      if (ct && w > 0 && h > 0) {
        const passStarts = interlaced ? [0, 4, 2, 1] : [0];
        const passSteps = interlaced ? [8, 8, 4, 2] : [1];
        let srcRow = 0;
        for (let p = 0; p < passStarts.length; p++) {
          for (let y = passStarts[p]; y < h; y += passSteps[p]) {
            const dy = top + y;
            if (dy >= 0 && dy < height) {
              const rowOff = srcRow * w;
              for (let x = 0; x < w; x++) {
                const ci = indices[rowOff + x];
                if (hasTrans && ci === transIndex) continue;
                const dx = left + x;
                if (dx < 0 || dx >= width) continue;
                const dst = (dy * width + dx) * 4;
                const cOff = ci * 3;
                canvasBuf[dst] = ct[cOff] || 0;
                canvasBuf[dst + 1] = ct[cOff + 1] || 0;
                canvasBuf[dst + 2] = ct[cOff + 2] || 0;
                canvasBuf[dst + 3] = 255;
              }
            }
            srcRow++;
          }
        }
      }
      rawFrames.push({ rgba: new Uint8ClampedArray(canvasBuf), delayCs });
      if (disposal === 2) {
        for (let y = 0; y < h; y++) {
          const dy = top + y;
          if (dy < 0 || dy >= height) continue;
          for (let x = 0; x < w; x++) {
            const dx = left + x;
            if (dx < 0 || dx >= width) continue;
            const dst = (dy * width + dx) * 4;
            canvasBuf[dst] = 0;
            canvasBuf[dst + 1] = 0;
            canvasBuf[dst + 2] = 0;
            canvasBuf[dst + 3] = 0;
          }
        }
      } else if (disposal === 3 && prevCanvas) {
        canvasBuf.set(prevCanvas);
      }
      disposal = 0;
      hasTrans = false;
      delayCs = 0;
      transIndex = 0;
      continue;
    }
    break;
  }

  const allZero = rawFrames.length > 0 && rawFrames.every((f) => f.delayCs === 0);
  let cursorMs = 0;
  const frames = rawFrames.map((f) => {
    const delayMs = allZero ? 100 : f.delayCs > 0 ? f.delayCs * 10 : 100;
    const startMs = cursorMs;
    const endMs = cursorMs + delayMs;
    cursorMs = endMs;
    const imageData =
      typeof ImageData === "function"
        ? new ImageData(f.rgba, width, height)
        : { width, height, data: f.rgba };
    return { imageData, delayMs, startMs, endMs };
  });
  const totalDurationMs = cursorMs > 0 ? cursorMs : 100;
  return { width, height, frames, totalDurationMs, isAnimated: frames.length > 1 };
}

export function computeLockstepFrameIndices(officialSeq, oursSeq, elapsedMs) {
  const findFrame = (seq, ms) => {
    if (!seq || !seq.frames || seq.frames.length <= 1) return 0;
    const total = seq.totalDurationMs > 0 ? seq.totalDurationMs : seq.frames.length * 100;
    const t = ((ms % total) + total) % total;
    for (let i = 0; i < seq.frames.length; i++) {
      if (t >= seq.frames[i].startMs && t < seq.frames[i].endMs) return i;
    }
    return seq.frames.length - 1;
  };
  const offAnim = Boolean(officialSeq && officialSeq.frames && officialSeq.frames.length > 1);
  const oursAnim = Boolean(oursSeq && oursSeq.frames && oursSeq.frames.length > 1);
  if (offAnim && oursAnim) {
    const offDur = officialSeq.totalDurationMs > 0 ? officialSeq.totalDurationMs : officialSeq.frames.length * 100;
    const oursDur = oursSeq.totalDurationMs > 0 ? oursSeq.totalDurationMs : oursSeq.frames.length * 100;
    const sameFrameCount = officialSeq.frames.length === oursSeq.frames.length;
    const nearEqual =
      Math.abs(offDur - oursDur) <= 80 ||
      (sameFrameCount && Math.abs(offDur - oursDur) <= Math.round(Math.max(offDur, oursDur) * 0.15));
    const cycleMs = nearEqual ? oursDur : Math.max(oursDur, offDur);
    const phase = (((elapsedMs % cycleMs) + cycleMs) % cycleMs) / cycleMs;
    const oursIdx = findFrame(oursSeq, phase * oursDur);
    const officialIdx =
      nearEqual && sameFrameCount
        ? oursIdx
        : findFrame(officialSeq, phase * offDur);
    return { officialIdx, oursIdx, phase, cycleMs };
  }
  if (oursAnim) {
    const cycleMs = oursSeq.totalDurationMs > 0 ? oursSeq.totalDurationMs : oursSeq.frames.length * 100;
    const phase = (((elapsedMs % cycleMs) + cycleMs) % cycleMs) / cycleMs;
    return { officialIdx: 0, oursIdx: findFrame(oursSeq, phase * cycleMs), phase, cycleMs };
  }
  if (offAnim) {
    const cycleMs = officialSeq.totalDurationMs > 0 ? officialSeq.totalDurationMs : officialSeq.frames.length * 100;
    const phase = (((elapsedMs % cycleMs) + cycleMs) % cycleMs) / cycleMs;
    return { officialIdx: findFrame(officialSeq, phase * cycleMs), oursIdx: 0, phase, cycleMs };
  }
  return { officialIdx: 0, oursIdx: 0, phase: 0, cycleMs: 1000 };
}

export function formatBytecodeAbiDisplay(abi) {
  const raw = String(abi ?? "");
  const m = raw.match(/^(.+:)([0-9a-fA-F]{16,})$/);
  if (!m) return raw;
  return `${m[1]}${m[2].slice(0, 10)}…`;
}

export function classifyShowcaseParity(item) {
  const isExact = Boolean(item && item.exact);
  const isStochastic = Boolean(item && item.hasRandom);
  const officialAnimated = Boolean(item && item.officialIsAnimated);

  let parityKind;
  let parityLabel;
  let parityClass;
  if (isExact) {
    parityKind = "exact";
    parityLabel = "EXACT";
    parityClass = "PASS parity-exact";
  } else if (isStochastic) {
    parityKind = "stochastic";
    parityLabel = "Stochastic Seed";
    parityClass = "parity-stochastic";
  } else {
    parityKind = "deterministic";
    parityLabel = "Deterministic Parity";
    parityClass = "parity-det";
  }

  return {
    parityKind,
    parityLabel,
    parityClass,
    officialRefKind: officialAnimated ? "official_gif" : "official_static",
    officialRefLabel: officialAnimated ? "Official Animated GIF" : "Official Static Ref",
    officialRefClass: officialAnimated ? "ref-animated" : "ref-static",
  };
}

export function composeOverlayRgba(offRgba, oursRgba, alpha = 0.5) {
  const len = Math.min(offRgba.length, oursRgba.length);
  const out = new Uint8ClampedArray(len);
  const a = Math.max(0, Math.min(1, Number(alpha)));
  const inv = 1 - a;
  for (let i = 0; i < len; i += 4) {
    const a1 = offRgba[i + 3] / 255;
    const a2 = oursRgba[i + 3] / 255;
    const aOut = a1 * inv + a2 * a;
    if (aOut > 0) {
      out[i] = Math.round((offRgba[i] * a1 * inv + oursRgba[i] * a2 * a) / aOut);
      out[i + 1] = Math.round((offRgba[i + 1] * a1 * inv + oursRgba[i + 1] * a2 * a) / aOut);
      out[i + 2] = Math.round((offRgba[i + 2] * a1 * inv + oursRgba[i + 2] * a2 * a) / aOut);
      out[i + 3] = Math.round(aOut * 255);
    }
  }
  return out;
}

export function computeDiffHighlightRgba(offRgba, oursRgba, gain = 4) {
  const len = Math.min(offRgba.length, oursRgba.length);
  const out = new Uint8ClampedArray(len);
  const ampGain = Math.max(1, Number(gain) || 4);
  let diffPixels = 0;
  let maxDiff = 0;
  const totalPixels = Math.floor(len / 4);
  for (let i = 0; i < len; i += 4) {
    const dr = Math.abs(offRgba[i] - oursRgba[i]);
    const dg = Math.abs(offRgba[i + 1] - oursRgba[i + 1]);
    const db = Math.abs(offRgba[i + 2] - oursRgba[i + 2]);
    const da = Math.abs(offRgba[i + 3] - oursRgba[i + 3]);
    const pxMax = Math.max(dr, dg, db, da);
    if (pxMax === 0) {
      if (offRgba[i + 3] === 0 && oursRgba[i + 3] === 0) continue;
      const luma = Math.round((offRgba[i] * 0.299 + offRgba[i + 1] * 0.587 + offRgba[i + 2] * 0.114) * 0.28);
      out[i] = luma;
      out[i + 1] = luma;
      out[i + 2] = Math.min(255, luma + 8);
      out[i + 3] = Math.max(96, Math.round(offRgba[i + 3] * 0.45));
    } else {
      diffPixels++;
      if (pxMax > maxDiff) maxDiff = pxMax;
      const amp = Math.min(255, Math.max(64, pxMax * ampGain));
      const t = amp / 255;
      out[i] = 255;
      out[i + 1] = t < 0.6 ? Math.round((t / 0.6) * 140) : Math.round(140 + ((t - 0.6) / 0.4) * 115);
      out[i + 2] = t < 0.45 ? Math.round((1 - t / 0.45) * 180) : 0;
      out[i + 3] = 255;
    }
  }
  return { data: out, diffPixels, totalPixels, maxDiff };
}

export function sortShowcaseGifs(items, sortMode = "default") {
  const list = Array.isArray(items) ? items.slice() : [];
  const labelOf = (item) => String(item?.canonicalName || item?.title || item?.name || "");
  if (sortMode === "rmse_desc") {
    list.sort((a, b) => Number(b.rmse ?? 0) - Number(a.rmse ?? 0) || labelOf(a).localeCompare(labelOf(b)));
  } else if (sortMode === "exact_first") {
    list.sort(
      (a, b) =>
        (b.exact ? 1 : 0) - (a.exact ? 1 : 0) ||
        Number(a.rmse ?? 0) - Number(b.rmse ?? 0) ||
        labelOf(a).localeCompare(labelOf(b)),
    );
  } else if (sortMode === "animated_first") {
    const isAnim = (g) => (Boolean(g?.isAnimated) || Boolean(g?.officialIsAnimated) ? 1 : 0);
    const frameCount = (g) => Number(g?.framesEvaluated || g?.framesExported || g?.officialFrames || 1);
    list.sort((a, b) => isAnim(b) - isAnim(a) || frameCount(b) - frameCount(a) || labelOf(a).localeCompare(labelOf(b)));
  } else if (sortMode === "name_asc") {
    list.sort((a, b) => labelOf(a).localeCompare(labelOf(b)));
  } else if (sortMode === "frames_desc") {
    list.sort(
      (a, b) =>
        Number(b.framesEvaluated || b.framesExported || 1) - Number(a.framesEvaluated || a.framesExported || 1) ||
        labelOf(a).localeCompare(labelOf(b)),
    );
  } else if (sortMode === "size_desc") {
    list.sort((a, b) => Number(b.byteLength || 0) - Number(a.byteLength || 0) || labelOf(a).localeCompare(labelOf(b)));
  }
  return list;
}

export function buildDashboardJs() {
  return `(() => {
  const state = {
    data: null,
    history: [],
    activeView: "matrix",
    activeViewport: "1440x900",
    metricTab: "jsTurn",
    gifFilter: "all",
    gifSort: "default",
    gifQuery: "",
    gifCompareMode: true,
    compareMode: "side-by-side", // "side-by-side" | "overlay" | "diff"
    overlayOpacity: 50, // 0..100
    gifPaused: false,
    filteredGifs: [],
    tblPlat: "all",
    tblStatus: "all",
    tblQuery: "",
    lbType: "shot", // "shot" | "gif"
    lbList: [],
    lbIdx: -1,
    lbCompare: false,
    lbGifMode: "official", // "official" | "triptych" | "ours"
    lbZoom: 0, // 0=fit, 1=1:1, 2=2x, 4=4x
    lbPaused: false,
    lbElapsedMs: 0,
    lastFocusedEl: null,
  };

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function bindCardActivate(el, onActivate) {
    if (!el) return;
    el.addEventListener("click", onActivate);
    el.addEventListener("keydown", (e) => {
      if (e.target !== el) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onActivate(e);
      }
    });
  }

  ${formatBytecodeAbiDisplay.toString()}

  ${classifyShowcaseParity.toString()}

  ${decodeGifBuffer.toString()}

  ${computeLockstepFrameIndices.toString()}

  ${composeOverlayRgba.toString()}

  ${computeDiffHighlightRgba.toString()}

  ${sortShowcaseGifs.toString()}

  const SORT_CYCLE = ["default", "rmse_desc", "exact_first", "animated_first"];
  const MAX_SEQ_CACHE = 96;
  const seqCache = new Map(); // url -> decoded sequence
  const seqInFlight = new Map(); // url -> Promise
  const visibleCards = new Set(); // Element (.gif-card)
  const cardEpochOffsets = new WeakMap(); // Element -> number
  let cardObserver = null;
  let globalPlayElapsedMs = 0;
  let lastRafTs = 0;
  let rafHandle = 0;
  let compositeDraws = 0;
  let scratchOffCanvas = null;
  let scratchOursCanvas = null;
  let scratchSrcCanvas = null;
  let reducedMotionMql = null;

  function touchCache(url, seq) {
    if (seqCache.has(url)) seqCache.delete(url);
    seqCache.set(url, seq);
    if (seqCache.size > MAX_SEQ_CACHE) {
      const activeUrls = new Set();
      visibleCards.forEach((card) => {
        card.querySelectorAll("canvas.sync-canvas").forEach((c) => {
          if (c.dataset.baseSrc) activeUrls.add(c.dataset.baseSrc);
          if (c.dataset.officialSrc) activeUrls.add(c.dataset.officialSrc);
          if (c.dataset.oursSrc) activeUrls.add(c.dataset.oursSrc);
        });
      });
      document.querySelectorAll("#lbBody canvas.lb-sync-canvas").forEach((c) => {
        if (c.dataset.baseSrc) activeUrls.add(c.dataset.baseSrc);
      });
      for (const [k, v] of seqCache.entries()) {
        if (seqCache.size <= MAX_SEQ_CACHE) break;
        if (activeUrls.has(k)) continue;
        if (v && v.frames) {
          for (const f of v.frames) {
            if (f.bitmap && typeof f.bitmap.close === "function") f.bitmap.close();
          }
        }
        seqCache.delete(k);
      }
    }
  }

  async function loadMediaSequence(url) {
    if (!url) return null;
    if (seqCache.has(url)) {
      const cached = seqCache.get(url);
      touchCache(url, cached);
      return cached;
    }
    if (seqInFlight.has(url)) return seqInFlight.get(url);
    const task = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error("HTTP " + res.status);
        const buf = await res.arrayBuffer();
        const u8 = new Uint8Array(buf);
        const isGif = u8.length >= 6 && u8[0] === 0x47 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x38;
        let seq;
        if (isGif) {
          seq = decodeGifBuffer(u8);
        } else {
          const blob = new Blob([u8]);
          let bitmap = null;
          let w = 0;
          let h = 0;
          if (typeof createImageBitmap === "function") {
            bitmap = await createImageBitmap(blob);
            w = bitmap.width;
            h = bitmap.height;
          } else {
            const objUrl = URL.createObjectURL(blob);
            bitmap = await new Promise((resolve, reject) => {
              const img = new Image();
              img.onload = () => { URL.revokeObjectURL(objUrl); resolve(img); };
              img.onerror = (e) => { URL.revokeObjectURL(objUrl); reject(e); };
              img.src = objUrl;
            });
            w = bitmap.naturalWidth || bitmap.width;
            h = bitmap.naturalHeight || bitmap.height;
          }
          seq = {
            width: w,
            height: h,
            frames: [{ bitmap, delayMs: 1000, startMs: 0, endMs: 1000 }],
            totalDurationMs: 1000,
            isAnimated: false,
          };
        }
        touchCache(url, seq);
        return seq;
      } catch (_err) {
        return null;
      } finally {
        seqInFlight.delete(url);
      }
    })();
    seqInFlight.set(url, task);
    return task;
  }

  function paintCanvasFrame(canvas, seq, frameIdx) {
    if (!canvas || !seq || !seq.frames || !seq.frames.length) return;
    const idx = Math.max(0, Math.min(frameIdx, seq.frames.length - 1));
    if (canvas._paintedSeq === seq && canvas._paintedIdx === idx) return;
    if (canvas.width !== seq.width || canvas.height !== seq.height) {
      canvas.width = seq.width;
      canvas.height = seq.height;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    const frame = seq.frames[idx];
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (frame.imageData) {
      ctx.putImageData(frame.imageData, 0, 0);
    } else if (frame.bitmap) {
      ctx.drawImage(frame.bitmap, 0, 0, seq.width, seq.height);
    }
    canvas._paintedSeq = seq;
    canvas._paintedIdx = idx;
    canvas.dataset.frameIndex = String(idx);
    canvas.dataset.frameCount = String(seq.frames.length);
  }

  function getScratchCanvas(kind) {
    if (kind === "off") {
      if (!scratchOffCanvas) scratchOffCanvas = document.createElement("canvas");
      return scratchOffCanvas;
    }
    if (kind === "ours") {
      if (!scratchOursCanvas) scratchOursCanvas = document.createElement("canvas");
      return scratchOursCanvas;
    }
    if (!scratchSrcCanvas) scratchSrcCanvas = document.createElement("canvas");
    return scratchSrcCanvas;
  }

  function extractFrameRgba(seq, frameIdx, targetW, targetH, scratchKind) {
    if (!seq || !seq.frames || !seq.frames.length) return null;
    const idx = Math.max(0, Math.min(frameIdx, seq.frames.length - 1));
    const frame = seq.frames[idx];
    if (frame.imageData && seq.width === targetW && seq.height === targetH) {
      return frame.imageData.data;
    }
    const dst = getScratchCanvas(scratchKind);
    if (dst.width !== targetW || dst.height !== targetH) {
      dst.width = targetW;
      dst.height = targetH;
    }
    const dctx = dst.getContext("2d", { willReadFrequently: true });
    if (!dctx) return null;
    dctx.imageSmoothingEnabled = false;
    dctx.clearRect(0, 0, targetW, targetH);
    if (frame.imageData) {
      const src = getScratchCanvas("src");
      if (src.width !== seq.width || src.height !== seq.height) {
        src.width = seq.width;
        src.height = seq.height;
      }
      const sctx = src.getContext("2d", { willReadFrequently: true });
      if (!sctx) return null;
      sctx.putImageData(frame.imageData, 0, 0);
      dctx.drawImage(src, 0, 0, targetW, targetH);
    } else if (frame.bitmap) {
      dctx.drawImage(frame.bitmap, 0, 0, targetW, targetH);
    }
    return dctx.getImageData(0, 0, targetW, targetH).data;
  }

  function paintCompositeCanvas(canvas, container, offSeq, oursSeq, lock) {
    if (!canvas || !offSeq || !oursSeq) return;
    if (state.compareMode === "side-by-side") return;
    if (typeof document !== "undefined" && document.hidden) return;
    const mode = state.compareMode;
    const opacity = state.overlayOpacity;
    const key = mode + ":" + opacity + ":" + canvas.dataset.officialSrc + "@" + lock.officialIdx + "|" + canvas.dataset.oursSrc + "@" + lock.oursIdx;
    if (canvas._paintedCompositeKey === key) return;
    const outW = Math.max(1, Math.max(offSeq.width || 1, oursSeq.width || 1));
    const outH = Math.max(1, Math.max(offSeq.height || 1, oursSeq.height || 1));
    const offRgba = extractFrameRgba(offSeq, lock.officialIdx, outW, outH, "off");
    const oursRgba = extractFrameRgba(oursSeq, lock.oursIdx, outW, outH, "ours");
    if (!offRgba || !oursRgba) return;
    if (canvas.width !== outW || canvas.height !== outH) {
      canvas.width = outW;
      canvas.height = outH;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    let outRgba;
    let diffStats = null;
    if (mode === "overlay") {
      outRgba = composeOverlayRgba(offRgba, oursRgba, opacity / 100);
    } else {
      diffStats = computeDiffHighlightRgba(offRgba, oursRgba, 4);
      outRgba = diffStats.data;
    }
    const imgData = new ImageData(outRgba, outW, outH);
    ctx.clearRect(0, 0, outW, outH);
    ctx.putImageData(imgData, 0, 0);
    compositeDraws++;
    canvas._paintedCompositeKey = key;
    canvas.dataset.compareMode = mode;
    canvas.dataset.frameIndex = String(oursSeq.frames.length > 1 ? lock.oursIdx : lock.officialIdx);
    canvas.dataset.frameCount = String(Math.max(oursSeq.frames.length, offSeq.frames.length));
    canvas.dataset.compositeRendered = "1";
    const labelEl = container ? container.querySelector(".gif-pane-label") : null;
    if (labelEl) {
      if (mode === "overlay") {
        labelEl.textContent = "Overlay " + opacity + "% · Official ⇄ Ours";
      } else if (diffStats) {
        const pct = diffStats.totalPixels > 0 ? ((diffStats.diffPixels / diffStats.totalPixels) * 100).toFixed(1) : "0.0";
        labelEl.textContent =
          diffStats.diffPixels === 0
            ? "Diff Highlight · 0px (EXACT)"
            : "Diff Highlight 4× · " + pct + "% (" + diffStats.diffPixels + "px · Δ" + diffStats.maxDiff + ")";
      }
    }
  }

  function getCardSequences(container) {
    if (!container) return { offCanvas: null, oursCanvas: null, compCanvas: null, offSeq: null, oursSeq: null };
    const compCanvas = container.querySelector('canvas.sync-canvas[data-role="composite"]');
    if (compCanvas) {
      return {
        offCanvas: null,
        oursCanvas: null,
        compCanvas,
        offSeq: seqCache.get(compCanvas.dataset.officialSrc) || null,
        oursSeq: seqCache.get(compCanvas.dataset.oursSrc) || null,
      };
    }
    const offCanvas = container.querySelector('canvas.sync-canvas[data-role="official"]');
    const oursCanvas = container.querySelector('canvas.sync-canvas[data-role="ours"]');
    return {
      offCanvas,
      oursCanvas,
      compCanvas: null,
      offSeq: offCanvas ? seqCache.get(offCanvas.dataset.baseSrc) || null : null,
      oursSeq: oursCanvas ? seqCache.get(oursCanvas.dataset.baseSrc) || null : null,
    };
  }

  function paintContainerPair(container, elapsedMs) {
    if (!container) return null;
    const { offCanvas, oursCanvas, compCanvas, offSeq, oursSeq } = getCardSequences(container);
    if (!offSeq && !oursSeq) return null;
    const lock = computeLockstepFrameIndices(offSeq, oursSeq, elapsedMs);
    if (compCanvas) {
      if (state.compareMode !== "side-by-side" && !(typeof document !== "undefined" && document.hidden)) {
        if (offSeq && oursSeq) {
          paintCompositeCanvas(compCanvas, container, offSeq, oursSeq, lock);
        } else if (oursSeq) {
          paintCanvasFrame(compCanvas, oursSeq, lock.oursIdx);
        }
      }
    } else {
      if (offCanvas && offSeq) paintCanvasFrame(offCanvas, offSeq, lock.officialIdx);
      if (oursCanvas && oursSeq) paintCanvasFrame(oursCanvas, oursSeq, lock.oursIdx);
    }
    const frameTag = container.querySelector(".gif-card-frame");
    if (frameTag) {
      const refSeq = oursSeq && oursSeq.frames.length > 1 ? oursSeq : offSeq || oursSeq;
      if (refSeq && refSeq.frames.length > 1) {
        const refIdx = refSeq === oursSeq ? lock.oursIdx : lock.officialIdx;
        if (frameTag._lastIdx !== refIdx || frameTag._lastTotal !== refSeq.frames.length) {
          frameTag.textContent = "F" + (refIdx + 1) + "/" + refSeq.frames.length;
          frameTag._lastIdx = refIdx;
          frameTag._lastTotal = refSeq.frames.length;
        }
      }
    }
    return { offSeq, oursSeq, lock };
  }

  function getWallReferenceSequence() {
    for (const card of visibleCards) {
      const { offSeq, oursSeq } = getCardSequences(card);
      if (oursSeq && oursSeq.frames.length > 1) {
        return { card, offSeq, oursSeq, primarySeq: oursSeq };
      }
      if (offSeq && offSeq.frames.length > 1) {
        return { card, offSeq, oursSeq, primarySeq: offSeq };
      }
    }
    return null;
  }

  function updateWallPlayerHud() {
    const scrubber = $("gifWallScrubber");
    const readout = $("gifWallFrameReadout");
    if (!scrubber && !readout) return;
    const ref = getWallReferenceSequence();
    if (!ref || !ref.primarySeq || ref.primarySeq.frames.length <= 1) {
      if (scrubber) {
        scrubber.max = "0";
        scrubber.value = "0";
        scrubber.disabled = true;
      }
      if (readout) readout.textContent = "Static · Frame 1 / 1";
      return;
    }
    const offset = cardEpochOffsets.get(ref.card) || 0;
    const elapsed = Math.max(0, globalPlayElapsedMs - offset);
    const lock = computeLockstepFrameIndices(ref.offSeq, ref.oursSeq, elapsed);
    const total = ref.primarySeq.frames.length;
    const idx = ref.primarySeq === ref.oursSeq ? lock.oursIdx : lock.officialIdx;
    if (scrubber) {
      scrubber.max = String(Math.max(0, total - 1));
      scrubber.value = String(idx);
      scrubber.disabled = false;
    }
    if (readout) {
      const pct = Math.round((lock.phase || 0) * 100);
      readout.textContent = "Frame " + (idx + 1) + " / " + total + " · " + pct + "%";
    }
  }

  function syncWallPlayPauseButton() {
    const btn = $("btnGifPlayPause");
    if (!btn) return;
    btn.textContent = state.gifPaused ? "▶ Play All" : "⏸ Pause All";
    btn.setAttribute("aria-pressed", state.gifPaused ? "true" : "false");
  }

  function stepWallFrame(delta) {
    const ref = getWallReferenceSequence();
    if (!ref || !ref.primarySeq || ref.primarySeq.frames.length <= 1) return;
    state.gifPaused = true;
    stopMasterClock();
    syncWallPlayPauseButton();
    const offset = cardEpochOffsets.get(ref.card) || 0;
    const curLock = computeLockstepFrameIndices(ref.offSeq, ref.oursSeq, Math.max(0, globalPlayElapsedMs - offset));
    const curIdx = ref.primarySeq === ref.oursSeq ? curLock.oursIdx : curLock.officialIdx;
    const n = ref.primarySeq.frames.length;
    const nextIdx = ((curIdx + delta) % n + n) % n;
    const targetFrame = ref.primarySeq.frames[nextIdx];
    const total = ref.primarySeq.totalDurationMs || n * 100;
    const u = (targetFrame.startMs + Math.min(1, targetFrame.delayMs * 0.25)) / total;
    visibleCards.forEach((card) => cardEpochOffsets.delete(card));
    globalPlayElapsedMs = u * curLock.cycleMs;
    paintAllVisibleNow();
  }

  function seekWallToFrameIndex(targetIdx) {
    const ref = getWallReferenceSequence();
    if (!ref || !ref.primarySeq || ref.primarySeq.frames.length <= 1) return;
    const curLock = computeLockstepFrameIndices(ref.offSeq, ref.oursSeq, globalPlayElapsedMs);
    const idx = Math.max(0, Math.min(ref.primarySeq.frames.length - 1, Number(targetIdx) || 0));
    const targetFrame = ref.primarySeq.frames[idx];
    const total = ref.primarySeq.totalDurationMs || ref.primarySeq.frames.length * 100;
    const u = (targetFrame.startMs + Math.min(1, targetFrame.delayMs * 0.25)) / total;
    visibleCards.forEach((card) => cardEpochOffsets.delete(card));
    globalPlayElapsedMs = u * curLock.cycleMs;
    paintAllVisibleNow();
  }

  function updateLightboxPlayerHud(painted) {
    const readout = $("lbFrameReadout");
    const scrubber = $("lbFrameScrubber");
    if (!readout && !scrubber) return;
    const primarySeq = (painted && (painted.oursSeq && painted.oursSeq.frames.length > 1 ? painted.oursSeq : painted.offSeq || painted.oursSeq)) || null;
    if (!primarySeq || !primarySeq.frames.length) return;
    const total = primarySeq.frames.length;
    const idx = primarySeq === painted.oursSeq ? painted.lock.oursIdx : painted.lock.officialIdx;
    if (scrubber) {
      scrubber.max = String(Math.max(0, total - 1));
      scrubber.value = String(idx);
      scrubber.disabled = total <= 1;
    }
    if (readout) {
      readout.textContent = "Frame " + (idx + 1) + " / " + total;
    }
  }

  function paintAllVisibleNow() {
    if (typeof document !== "undefined" && document.hidden) return;
    const lbOpen = $("lightboxModal") && $("lightboxModal").classList.contains("open") && state.lbType === "gif";
    if (lbOpen) {
      const painted = paintContainerPair($("lbBody"), state.lbElapsedMs);
      if (painted) updateLightboxPlayerHud(painted);
    }
    if (state.activeView === "showcase-gifs") {
      visibleCards.forEach((card) => {
        const offset = cardEpochOffsets.get(card) || 0;
        paintContainerPair(card, Math.max(0, globalPlayElapsedMs - offset));
      });
      updateWallPlayerHud();
    }
  }

  function ensureCardLoaded(card) {
    if (!card) return;
    const urls = [];
    card.querySelectorAll("canvas.sync-canvas").forEach((c) => {
      if (c.dataset.baseSrc) urls.push(c.dataset.baseSrc);
      if (c.dataset.officialSrc) urls.push(c.dataset.officialSrc);
      if (c.dataset.oursSrc) urls.push(c.dataset.oursSrc);
    });
    for (const url of urls) {
      if (url && !seqCache.has(url)) {
        loadMediaSequence(url).then(() => paintAllVisibleNow());
      }
    }
  }

  function stopMasterClock() {
    if (rafHandle) {
      cancelAnimationFrame(rafHandle);
      rafHandle = 0;
    }
    lastRafTs = 0;
  }

  function shouldRunMasterClock() {
    if (typeof document !== "undefined" && document.hidden) return false;
    const lbOpen = $("lightboxModal") && $("lightboxModal").classList.contains("open") && state.lbType === "gif";
    if (lbOpen && !state.lbPaused) return true;
    if (state.activeView === "showcase-gifs" && !state.gifPaused && visibleCards.size > 0) return true;
    return false;
  }

  function masterClockTick(ts) {
    rafHandle = 0;
    if (!shouldRunMasterClock()) {
      lastRafTs = 0;
      return;
    }
    const dt = lastRafTs ? Math.min(100, Math.max(0, ts - lastRafTs)) : 0;
    lastRafTs = ts;
    const lbOpen = $("lightboxModal") && $("lightboxModal").classList.contains("open") && state.lbType === "gif";
    if (state.activeView === "showcase-gifs" && !state.gifPaused) {
      globalPlayElapsedMs += dt;
    }
    if (lbOpen && !state.lbPaused) {
      state.lbElapsedMs += dt;
    }
    paintAllVisibleNow();
    if (shouldRunMasterClock()) {
      rafHandle = requestAnimationFrame(masterClockTick);
    }
  }

  function kickMasterClock() {
    if (typeof document !== "undefined" && document.hidden) {
      stopMasterClock();
      return;
    }
    paintAllVisibleNow();
    if (shouldRunMasterClock()) {
      if (!rafHandle) {
        lastRafTs = 0;
        rafHandle = requestAnimationFrame(masterClockTick);
      }
    } else {
      stopMasterClock();
    }
  }

  function resetGlobalClockToZero() {
    globalPlayElapsedMs = 0;
    visibleCards.forEach((card) => cardEpochOffsets.delete(card));
    paintAllVisibleNow();
    kickMasterClock();
  }

  function stepLightboxFrame(delta) {
    const lbBody = $("lbBody");
    if (!lbBody) return;
    const offCanvas = lbBody.querySelector('canvas.sync-canvas[data-role="official"]');
    const oursCanvas = lbBody.querySelector('canvas.sync-canvas[data-role="ours"]');
    const offSeq = offCanvas ? seqCache.get(offCanvas.dataset.baseSrc) : null;
    const oursSeq = oursCanvas ? seqCache.get(oursCanvas.dataset.baseSrc) : null;
    const primarySeq = oursSeq && oursSeq.frames.length > 1 ? oursSeq : offSeq || oursSeq;
    if (!primarySeq || primarySeq.frames.length <= 1) return;
    state.lbPaused = true;
    const btnPP = $("btnLbPlayPause");
    if (btnPP) {
      btnPP.textContent = "▶ Play";
      btnPP.setAttribute("aria-pressed", "true");
    }
    const curLock = computeLockstepFrameIndices(offSeq, oursSeq, state.lbElapsedMs);
    const curIdx = primarySeq === oursSeq ? curLock.oursIdx : curLock.officialIdx;
    const n = primarySeq.frames.length;
    const nextIdx = ((curIdx + delta) % n + n) % n;
    const targetFrame = primarySeq.frames[nextIdx];
    const total = primarySeq.totalDurationMs || n * 100;
    const u = (targetFrame.startMs + Math.min(1, targetFrame.delayMs * 0.25)) / total;
    state.lbElapsedMs = u * curLock.cycleMs;
    paintAllVisibleNow();
  }

  function seekLightboxToFrameIndex(targetIdx) {
    const lbBody = $("lbBody");
    if (!lbBody) return;
    const offCanvas = lbBody.querySelector('canvas.sync-canvas[data-role="official"]');
    const oursCanvas = lbBody.querySelector('canvas.sync-canvas[data-role="ours"]');
    const offSeq = offCanvas ? seqCache.get(offCanvas.dataset.baseSrc) : null;
    const oursSeq = oursCanvas ? seqCache.get(oursCanvas.dataset.baseSrc) : null;
    const primarySeq = oursSeq && oursSeq.frames.length > 1 ? oursSeq : offSeq || oursSeq;
    if (!primarySeq || primarySeq.frames.length <= 1) return;
    const curLock = computeLockstepFrameIndices(offSeq, oursSeq, state.lbElapsedMs);
    const idx = Math.max(0, Math.min(primarySeq.frames.length - 1, Number(targetIdx) || 0));
    const targetFrame = primarySeq.frames[idx];
    const total = primarySeq.totalDurationMs || primarySeq.frames.length * 100;
    const u = (targetFrame.startMs + Math.min(1, targetFrame.delayMs * 0.25)) / total;
    state.lbElapsedMs = u * curLock.cycleMs;
    paintAllVisibleNow();
  }

  function syncCompareModeControls() {
    const group = $("gifCompareModeGroup");
    if (group) {
      group.querySelectorAll(".seg-btn").forEach((btn) => {
        const isAct = state.gifCompareMode && btn.dataset.compareMode === state.compareMode;
        btn.classList.toggle("active", isAct);
        btn.setAttribute("aria-pressed", isAct ? "true" : "false");
      });
    }
    const opWrap = $("gifOverlayOpacityWrap");
    if (opWrap) {
      opWrap.style.display = state.gifCompareMode && state.compareMode === "overlay" ? "inline-flex" : "none";
    }
    const opSlider = $("gifOverlayOpacity");
    if (opSlider) opSlider.value = String(state.overlayOpacity);
    const opVal = $("gifOverlayOpacityVal");
    if (opVal) opVal.textContent = state.overlayOpacity + "%";
  }

  function setCompareMode(mode) {
    if (!["side-by-side", "overlay", "diff"].includes(mode)) return;
    state.compareMode = mode;
    state.gifCompareMode = true;
    syncCompareModeControls();
    renderGifWall();
  }

  function cycleGifSort() {
    const idx = SORT_CYCLE.indexOf(state.gifSort);
    const next = SORT_CYCLE[(idx + 1) % SORT_CYCLE.length];
    state.gifSort = next;
    const sortEl = $("gifSort");
    if (sortEl) sortEl.value = next;
    renderGifWall();
  }

  function hasActiveGifFilters() {
    return state.gifFilter !== "all" || state.gifQuery.trim() !== "" || state.gifSort !== "default";
  }

  function resetGifFilters() {
    state.gifFilter = "all";
    state.gifQuery = "";
    state.gifSort = "default";
    const searchEl = $("gifSearch");
    if (searchEl) searchEl.value = "";
    const sortEl = $("gifSort");
    if (sortEl) sortEl.value = "default";
    renderGifFilters();
    renderGifWall();
  }

  window.__BITDANCE_SYNC_PLAYER__ = {
    decodeGifBuffer,
    computeLockstepFrameIndices,
    composeOverlayRgba,
    computeDiffHighlightRgba,
    sortShowcaseGifs,
    getState: () => ({
      activeView: state.activeView,
      gifPaused: state.gifPaused,
      lbPaused: state.lbPaused,
      lbZoom: state.lbZoom,
      compareMode: state.compareMode,
      overlayOpacity: state.overlayOpacity,
      gifSort: state.gifSort,
      compositeDraws,
      globalPlayElapsedMs,
      lbElapsedMs: state.lbElapsedMs,
      cacheSize: seqCache.size,
      visibleCardCount: visibleCards.size,
      rafActive: Boolean(rafHandle),
      documentHidden: typeof document !== "undefined" ? Boolean(document.hidden) : false,
      hasActiveGifFilters: hasActiveGifFilters(),
    }),
  };

  const VIEW_HASH_MAP = {
    matrix: "matrix",
    "showcase-gifs": "showcase-gifs",
    performance: "benchmarks",
  };

  function resolveInitialView() {
    const h = (window.location.hash || "").replace(/^#/, "");
    if (h === "showcase-gifs" || h === "matrix") return h;
    if (h === "benchmarks" || h === "performance") return "performance";
    return "matrix";
  }

  async function init() {
    if (typeof window.matchMedia === "function") {
      reducedMotionMql = window.matchMedia("(prefers-reduced-motion: reduce)");
      if (reducedMotionMql.matches) {
        state.gifPaused = true;
        state.lbPaused = true;
      }
      if (typeof reducedMotionMql.addEventListener === "function") {
        reducedMotionMql.addEventListener("change", (ev) => {
          if (ev.matches) {
            state.gifPaused = true;
            state.lbPaused = true;
            syncWallPlayPauseButton();
            stopMasterClock();
          }
        });
      }
    }
    const [dataRes, histRes] = await Promise.all([
      fetch("./data/latest.json", { cache: "no-store" }),
      fetch("./history/index.json", { cache: "no-store" }).catch(() => null),
    ]);
    state.data = await dataRes.json();
    if (histRes && histRes.ok) {
      const h = await histRes.json();
      state.history = Array.isArray(h?.snapshots) ? h.snapshots : [];
    }
    state.activeView = resolveInitialView();
    renderAll();
    syncWallPlayPauseButton();
    bindEvents();
  }

  function setActiveView(view) {
    state.activeView = view;
    const hashName = VIEW_HASH_MAP[view] || view;
    if (window.location.hash !== "#" + hashName) {
      history.replaceState(null, "", "#" + hashName);
    }
    document.querySelectorAll(".nav-tab").forEach((b) => {
      const isAct = b.dataset.view === view;
      b.classList.toggle("active", isAct);
      b.setAttribute("aria-selected", isAct ? "true" : "false");
    });
    document.querySelectorAll(".view-pane").forEach((p) => p.classList.toggle("active", p.id === "view-" + view));
    kickMasterClock();
  }

  function renderAll() {
    renderBanner();
    renderNavCounts();
    renderPlatformStrip();
    renderViewportBar();
    renderFeatureMatrix();
    renderDiagnosticDrawer();
    renderGifFallbackBanner();
    renderGifFilters();
    renderGifWall();
    renderKpis();
    renderPerfChart();
    renderConformancePanel();
    renderChecksTable();
    setActiveView(state.activeView);
  }

  function renderBanner() {
    const d = state.data;
    const verdict = $("verdictBadge");
    verdict.textContent = d.overallStatus;
    verdict.className = "verdict " + (d.overallOk ? "pass" : "fail");
    $("commitChip").textContent = "SHA " + d.commitShort;
    $("commitChip").title = d.commitSha;
    $("timeChip").textContent = new Date(d.timestamp).toLocaleString();
    const sdkFull = "SDK " + d.sdkVersion + " · " + d.bytecodeAbi;
    const sdkChip = $("sdkChip");
    sdkChip.textContent = "SDK " + d.sdkVersion + " · " + formatBytecodeAbiDisplay(d.bytecodeAbi);
    sdkChip.title = sdkFull;
    sdkChip.dataset.fullAbi = sdkFull;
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

  function renderNavCounts() {
    const d = state.data;
    $("navMatrixCount").textContent = "5 Viewports × 6 Features";
    const gifCount = (d.showcaseGifs || []).length;
    const isCarried = Boolean(d.showcaseGifsFallback && d.showcaseGifsFallback.carriedForward);
    $("navGifsCount").textContent = String(gifCount) + (isCarried ? " GIFs (fallback)" : " GIFs");
    $("navPerfCount").textContent = String((d.checks || []).length) + " Checks";
  }

  function renderGifFallbackBanner() {
    const el = $("gifFallbackBanner");
    if (!el) return;
    const fb = state.data?.showcaseGifsFallback;
    if (fb && fb.carriedForward) {
      const srcLabel = fb.sourceRunId ? "Run #" + fb.sourceRunId : "prior deployed snapshot";
      const shaPart = fb.sourceCommitShort ? " (" + fb.sourceCommitShort + ")" : "";
      el.innerHTML =
        '<span><strong>Fallback Showcase Gallery (Carried Forward)</strong> · Current run produced 0 fresh Showcase GIFs; showing ' +
        esc(fb.count || (state.data.showcaseGifs || []).length) +
        " carried-forward GIFs from " +
        esc(srcLabel + shaPart) +
        ".</span>" +
        '<span class="chip warn">Carried Forward</span>';
      el.classList.add("visible");
    } else {
      el.innerHTML = "";
      el.classList.remove("visible");
    }
  }

  function renderPlatformStrip() {
    $("platformStrip").innerHTML = state.data.platforms
      .map(
        (p) =>
          '<div class="pcard">' +
          '<div class="pcard-top"><span class="pcard-name">' + esc(p.shortLabel) + '</span><span class="badge ' + esc(p.status) + '">' + esc(p.status) + "</span></div>" +
          '<div class="pcard-sub">' + esc(p.arch) + " · " + esc(p.bundleSizeLabel) + "</div>" +
          '<div class="pcard-sub">Pass ' + p.passRatePct + "% · P95 " + (p.perf.jsTurnP95Ms ? p.perf.jsTurnP95Ms + "ms" : "—") + "</div>" +
          "</div>",
      )
      .join("");
  }

  function renderViewportBar() {
    const vps = state.data.matrixSchema?.viewports || [];
    $("vpBar").innerHTML =
      '<span class="sub" style="margin-right:4px;font-weight:700">Viewport:</span>' +
      vps
        .map(
          (v) =>
            '<button class="vp-btn' + (state.activeViewport === v.key ? " active" : "") + '" type="button" aria-pressed="' + (state.activeViewport === v.key ? "true" : "false") + '" data-vp="' + esc(v.key) + '">' +
            esc(v.label) +
            "</button>",
        )
        .join("");
    $("vpBar").querySelectorAll(".vp-btn").forEach((b) =>
      b.addEventListener("click", () => {
        state.activeViewport = b.dataset.vp;
        renderViewportBar();
        renderFeatureMatrix();
      }),
    );
  }

  function renderFeatureMatrix() {
    const schema = state.data.matrixSchema;
    const vpCfg = (schema?.viewports || []).find((v) => v.key === state.activeViewport) || schema?.viewports?.[0];
    if (!vpCfg) return;
    const platMap = new Map(state.data.platforms.map((p) => [p.id, p]));
    const vpMatrix = state.data.featureMatrix?.[vpCfg.key] || {};
    const isPortrait = vpCfg.key === "390x844" || vpCfg.key === "820x1180";

    const headerCells =
      '<th>Feature Checkpoint (' + esc(vpCfg.key) + ")</th>" +
      vpCfg.platforms
        .map((pid) => {
          const p = platMap.get(pid);
          return (
            "<th>" +
            esc(p ? p.label : pid) +
            (p ? ' <span class="badge ' + esc(p.status) + '">' + esc(p.status) + "</span>" : "") +
            "</th>"
          );
        })
        .join("");

    const flatShots = [];
    const bodyRows = (schema.rows || [])
      .map((row) => {
        const rowCells = vpMatrix[row.stepId] || {};
        const tds = vpCfg.platforms
          .map((pid) => {
            const shot = rowCells[pid];
            if (!shot) {
              return '<td><div class="mcell-empty">Not captured</div></td>';
            }
            const idx = flatShots.length;
            flatShots.push(shot);
            return (
              '<td><div class="mcell" tabindex="0" role="button" aria-label="Inspect ' + esc(shot.platformLabel + " " + row.title) + '" data-shot-idx="' + idx + '">' +
              '<div class="mcell-img' + (isPortrait ? " portrait" : "") + '">' +
              '<img loading="lazy" src="./' + esc(shot.src) + '" alt="' + esc(shot.title) + '"></div>' +
              '<div class="mcell-ft"><span>' + (shot.width && shot.height ? shot.width + "×" + shot.height : esc(shot.viewportKey)) + "</span>" +
              "<span>" + (shot.triggerMs ? shot.triggerMs + "ms" : Math.round((shot.byteLength || 0) / 1024) + "KB") + "</span></div>" +
              "</div></td>"
            );
          })
          .join("");
        return (
          "<tr>" +
          '<td><div class="matrix-row-hd">' + esc(row.title) + '</div><div class="matrix-row-sub">' + esc(row.stepId) + "</div></td>" +
          tds +
          "</tr>"
        );
      })
      .join("");

    $("matrixContainer").innerHTML =
      '<table class="matrix-table"><thead><tr>' + headerCells + "</tr></thead><tbody>" + bodyRows + "</tbody></table>";

    $("matrixContainer").querySelectorAll(".mcell").forEach((el) => {
      bindCardActivate(el, () => {
        openShotLightbox(flatShots, Number(el.dataset.shotIdx));
      });
    });
  }

  function renderDiagnosticDrawer() {
    const diags = state.data.diagnosticScreenshots || [];
    $("diagSummary").textContent = "Diagnostic / Stress & Legacy Captures (" + diags.length + " items — collapsed by default)";
    if (!diags.length) {
      $("diagGrid").innerHTML = '<div class="empty">No auxiliary diagnostic captures.</div>';
      return;
    }
    $("diagGrid").innerHTML = diags
      .map(
        (s, idx) =>
          '<div class="mcell" tabindex="0" role="button" aria-label="Inspect diagnostic ' + esc(s.platform + " " + s.stepId) + '" data-diag-idx="' + idx + '">' +
          '<div class="mcell-img"><img loading="lazy" src="./' + esc(s.src) + '" alt="' + esc(s.title) + '"></div>' +
          '<div class="mcell-ft"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(s.platform + " · " + s.stepId) + "</span>" +
          "<span>" + esc(s.viewportKey) + "</span></div></div>",
      )
      .join("");
    $("diagGrid").querySelectorAll(".mcell").forEach((el) => {
      bindCardActivate(el, () => openShotLightbox(diags, Number(el.dataset.diagIdx)));
    });
  }

  function renderGifFilters() {
    const all = state.data.showcaseGifs || [];
    const counts = {
      all: all.length,
      classic: all.filter((g) => g.packTag === "classic").length,
      new50: all.filter((g) => g.packTag === "new50").length,
      w105: all.filter((g) => g.packTag === "w105").length,
      animated: all.filter((g) => g.isAnimated).length,
      static: all.filter((g) => !g.isAnimated).length,
      officialGif: all.filter((g) => g.officialIsAnimated).length,
      officialStatic: all.filter((g) => !g.officialIsAnimated).length,
      text: all.filter((g) => g.hasTextNode).length,
      exact: all.filter((g) => classifyShowcaseParity(g).parityKind === "exact").length,
      deterministic: all.filter((g) => classifyShowcaseParity(g).parityKind === "deterministic").length,
      stochastic: all.filter((g) => classifyShowcaseParity(g).parityKind === "stochastic").length,
      diff: all.filter((g) => !g.exact && g.rmse > 0).length,
    };
    const pills = [
      { id: "all", label: "All (" + counts.all + ")" },
      { id: "exact", label: "EXACT (" + counts.exact + ")" },
      { id: "deterministic", label: "Deterministic Parity (" + counts.deterministic + ")" },
      { id: "stochastic", label: "Stochastic Seed (" + counts.stochastic + ")" },
      { id: "officialGif", label: "Official Animated GIF (" + counts.officialGif + ")" },
      { id: "officialStatic", label: "Official Static Ref (" + counts.officialStatic + ")" },
      { id: "classic", label: "Classic (" + counts.classic + ")" },
      { id: "new50", label: "New v1.22 (" + counts.new50 + ")" },
      ...(counts.w105 > 0 ? [{ id: "w105", label: "W105B New (" + counts.w105 + ")" }] : []),
      { id: "animated", label: "Animated (" + counts.animated + ")" },
      { id: "static", label: "Static (" + counts.static + ")" },
      { id: "text", label: "Text / Font (" + counts.text + ")" },
      { id: "diff", label: "Diff > 0 (" + counts.diff + ")" },
    ];
    $("gifFilterPills").innerHTML = pills
      .map((p) => '<button class="pill' + (state.gifFilter === p.id ? " active" : "") + '" type="button" aria-pressed="' + (state.gifFilter === p.id ? "true" : "false") + '" data-gf="' + esc(p.id) + '">' + esc(p.label) + "</button>")
      .join("");
    $("gifFilterPills").querySelectorAll(".pill").forEach((b) =>
      b.addEventListener("click", () => {
        state.gifFilter = b.dataset.gf;
        renderGifFilters();
        renderGifWall();
      }),
    );
  }

  function renderGifWall() {
    const all = state.data.showcaseGifs || [];
    const q = state.gifQuery.trim().toLowerCase();
    let list = all.filter((g) => {
      const parity = classifyShowcaseParity(g);
      if (state.gifFilter === "classic" && g.packTag !== "classic") return false;
      if (state.gifFilter === "new50" && g.packTag !== "new50") return false;
      if (state.gifFilter === "w105" && g.packTag !== "w105") return false;
      if (state.gifFilter === "officialGif" && !g.officialIsAnimated) return false;
      if (state.gifFilter === "officialStatic" && g.officialIsAnimated) return false;
      if (state.gifFilter === "animated" && !g.isAnimated) return false;
      if (state.gifFilter === "static" && g.isAnimated) return false;
      if (state.gifFilter === "text" && !g.hasTextNode) return false;
      if (state.gifFilter === "exact" && parity.parityKind !== "exact") return false;
      if (state.gifFilter === "deterministic" && parity.parityKind !== "deterministic") return false;
      if (state.gifFilter === "stochastic" && parity.parityKind !== "stochastic") return false;
      if (state.gifFilter === "diff" && (g.exact || g.rmse <= 0)) return false;
      if (q && !(g.title + " " + (g.canonicalName || "") + " " + g.name + " " + g.packTag + " " + parity.parityLabel + " " + parity.officialRefLabel).toLowerCase().includes(q)) return false;
      return true;
    });

    list = sortShowcaseGifs(list, state.gifSort);

    state.filteredGifs = list;
    syncCompareModeControls();
    const countText = list.length + " / " + all.length + " showcases";
    $("gifCountLabel").textContent = countText;
    const stickyCount = $("gifStickyCount");
    if (stickyCount) {
      stickyCount.textContent = list.length + " / " + all.length + " match" + (list.length === 1 ? "" : "es");
      stickyCount.title = countText;
    }
    const resetBtn = $("btnGifResetFilters");
    if (resetBtn) {
      const filtersActive = hasActiveGifFilters();
      resetBtn.classList.toggle("has-filters", filtersActive);
      resetBtn.textContent = filtersActive ? "✕ Reset Filters" : "Reset Filters";
    }
    const toggleBtn = $("btnGifCompareToggle");
    if (toggleBtn) {
      toggleBtn.textContent = state.gifCompareMode ? "Compare: Official ⇄ Ours" : "View: Ours Only";
      toggleBtn.className = "btn" + (state.gifCompareMode ? " primary" : "");
      toggleBtn.setAttribute("aria-pressed", state.gifCompareMode ? "true" : "false");
    }
    const grid = $("gifGrid");
    grid.classList.toggle("compare-mode", state.gifCompareMode);
    if (!list.length) {
      grid.innerHTML = '<div class="empty">No Showcase GIFs match the active filters.</div>';
      updateWallPlayerHud();
      return;
    }

    if (cardObserver) {
      cardObserver.disconnect();
      cardObserver = null;
    }
    visibleCards.clear();

    grid.innerHTML = list
      .map((g, idx) => {
        const displayTitle = g.canonicalName || g.title || g.name;
        const parity = classifyShowcaseParity(g);
        const fpsVal = g.rawFps || g.fps || 30;
        const fEval = g.framesEvaluated || g.framesExported || 1;
        const durStr = Number(g.actualDurationSec || 0).toFixed(2) + "s";
        const offDurStr = Number(g.officialDurationSec || 0).toFixed(2) + "s";
        const offCls = g.officialIsAnimated ? "official-gif" : "official-static";
        const offLabel = g.officialIsAnimated
          ? "Official Animated GIF · " + (g.officialFrames || 1) + "f · " + offDurStr
          : "Official Static Ref";
        const oursIsAnimated = Boolean(g.isAnimated) && (g.framesUnique || 1) > 1;
        const oursLabel = oursIsAnimated
          ? "Ours · " + fEval + "/" + g.framesTotal + "f · " + durStr + " @ " + fpsVal + "fps"
          : "Ours Static · " + (g.width || 0) + "×" + (g.height || 0);
        const warnStaticMismatch = Boolean(g.officialIsAnimated && !oursIsAnimated);
        const warnIncomplete = g.fullDuration === false || fEval < g.framesTotal;
        const warnDrift = g.durationAligned === false || Number(g.durationDeltaSec || 0) > 0.025;
        const initW = Math.max(1, Number(g.width || g.officialWidth || 64));
        const initH = Math.max(1, Number(g.height || g.officialHeight || initW));
        const stageHtml =
          state.gifCompareMode && g.officialSrc
            ? state.compareMode === "side-by-side"
              ? '<div class="gif-stage-pair">' +
                '<div class="gif-pane"><span class="gif-pane-label ' + offCls + '" title="' + esc(offLabel) + '">' + esc(offLabel) + '</span>' +
                '<canvas class="showcase-gif sync-canvas" width="' + initW + '" height="' + initH + '" data-role="official" data-base-src="./' + esc(g.officialSrc) + '" aria-label="Official ' + esc(displayTitle) + '"></canvas></div>' +
                '<div class="gif-pane"><span class="gif-pane-label ours" title="' + esc(oursLabel) + '">' + esc(oursLabel) + '</span>' +
                '<canvas class="showcase-gif sync-canvas" width="' + initW + '" height="' + initH + '" data-role="ours" data-base-src="./' + esc(g.gifSrc) + '" aria-label="Ours ' + esc(displayTitle) + '"></canvas></div>' +
                "</div>"
              : '<div class="gif-stage-composite">' +
                '<span class="gif-pane-label ' + (state.compareMode === "overlay" ? "overlay" : "diff") + '">' +
                (state.compareMode === "overlay" ? "Overlay " + state.overlayOpacity + "% · Official ⇄ Ours" : "Diff Highlight 4× · |Official − Ours|") +
                "</span>" +
                '<canvas class="showcase-gif sync-canvas composite-canvas" width="' + initW + '" height="' + initH + '" data-role="composite" data-compare-mode="' + esc(state.compareMode) + '" data-official-src="./' + esc(g.officialSrc) + '" data-ours-src="./' + esc(g.gifSrc) + '" aria-label="' + esc(state.compareMode === "overlay" ? "Overlay " + displayTitle : "Diff Highlight " + displayTitle) + '"></canvas>' +
                "</div>"
            : '<div class="gif-stage"><canvas class="showcase-gif sync-canvas" width="' + initW + '" height="' + initH + '" data-role="ours" data-base-src="./' + esc(g.gifSrc) + '" aria-label="' + esc(displayTitle) + '"></canvas></div>';

        const parityMetric = parity.parityKind === "exact"
          ? ""
          : '<span>RMSE ' + g.rmse.toFixed(1) + " · SSIM " + g.ssim.toFixed(3) + "</span>";

        return (
          '<div class="gif-card" tabindex="0" role="button" aria-label="Inspect showcase ' + esc(displayTitle) + ' (' + esc(parity.parityLabel) + ', ' + esc(parity.officialRefLabel) + ')" data-gidx="' + idx + '">' +
          stageHtml +
          '<div class="gif-body">' +
          '<div class="gif-card-hd">' +
          '<div class="gif-title" title="' + esc(g.name) + '">' + esc(displayTitle) + "</div>" +
          '<button class="gif-sync-btn" type="button" aria-label="Sync restart ' + esc(displayTitle) + ' to Frame 0" title="Sync Replay Frame 0">↻</button>' +
          "</div>" +
          '<div class="gif-subtitle" title="' + esc(g.name) + '">' + esc(g.name) + "</div>" +
          '<div class="gif-meta">' +
          '<span class="badge ' + esc(g.packTag) + '">' + (g.packTag === "w105" ? "W105B" : g.packTag === "new50" ? "v1.22" : "Classic") + "</span>" +
          '<span class="badge ' + esc(parity.parityClass) + '">' + esc(parity.parityLabel) + "</span>" +
          '<span class="badge ' + esc(parity.officialRefClass) + '">' + esc(parity.officialRefLabel) + "</span>" +
          (g.hasTextNode ? '<span class="badge text">TEXT</span>' : "") +
          (warnStaticMismatch ? '<span class="badge FAIL">STATIC MISMATCH</span>' : "") +
          (warnIncomplete ? '<span class="badge warn">INCOMPLETE FRAMES</span>' : "") +
          (warnDrift ? '<span class="badge warn">DURATION DRIFT</span>' : "") +
          parityMetric +
          (oursIsAnimated ? '<span class="gif-card-frame">F1/' + fEval + "</span>" : "") +
          "<span>" + (oursIsAnimated ? fEval + "/" + g.framesTotal + "f@" + fpsVal + "fps · " + durStr : "Static") + "</span>" +
          "<span>" + g.width + "×" + g.height + "</span>" +
          "</div></div></div>"
        );
      })
      .join("");

    const cards = Array.from(grid.querySelectorAll(".gif-card"));
    if (typeof IntersectionObserver === "function") {
      cardObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              visibleCards.add(entry.target);
              ensureCardLoaded(entry.target);
            } else {
              visibleCards.delete(entry.target);
            }
          }
          kickMasterClock();
        },
        { rootMargin: "250px" },
      );
    }
    const vh = (typeof window !== "undefined" && window.innerHeight) || 900;
    cards.forEach((el) => {
      const syncBtn = el.querySelector(".gif-sync-btn");
      if (syncBtn) {
        syncBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          cardEpochOffsets.set(el, globalPlayElapsedMs);
          ensureCardLoaded(el);
          paintContainerPair(el, 0);
          kickMasterClock();
        });
      }
      bindCardActivate(el, () => openGifLightbox(list, Number(el.dataset.gidx)));
      if (cardObserver) {
        cardObserver.observe(el);
        const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
        if (rect && rect.height > 0 && rect.bottom >= -250 && rect.top <= vh + 250) {
          visibleCards.add(el);
          ensureCardLoaded(el);
        }
      } else {
        visibleCards.add(el);
        ensureCardLoaded(el);
      }
    });
    kickMasterClock();
  }

  function closeLightbox() {
    $("lightboxModal").classList.remove("open");
    if (state.lastFocusedEl && typeof state.lastFocusedEl.focus === "function" && document.contains(state.lastFocusedEl)) {
      state.lastFocusedEl.focus();
    }
    state.lastFocusedEl = null;
    kickMasterClock();
  }

  function getAvailableGifModes(item) {
    const modes = [];
    if (item?.officialSrc) modes.push("official");
    if (item?.triptychSrc) modes.push("triptych");
    modes.push("ours");
    return modes;
  }

  function openShotLightbox(list, idx) {
    state.lastFocusedEl = document.activeElement;
    state.lbType = "shot";
    state.lbList = list;
    state.lbIdx = idx;
    state.lbCompare = false;
    state.lbZoom = 0;
    renderLightbox();
    $("lightboxModal").classList.add("open");
    if ($("btnClose")) $("btnClose").focus();
  }

  function openGifLightbox(list, idx) {
    state.lastFocusedEl = document.activeElement;
    state.lbType = "gif";
    state.lbList = list;
    state.lbIdx = idx;
    const item = list[idx];
    state.lbGifMode = item?.officialSrc ? "official" : item?.triptychSrc ? "triptych" : "ours";
    state.lbCompare = state.lbGifMode !== "ours";
    state.lbZoom = 0;
    const prefersReducedMotion = Boolean(
      typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    state.lbPaused = prefersReducedMotion;
    state.lbElapsedMs = 0;
    renderLightbox();
    $("lightboxModal").classList.add("open");
    if ($("btnClose")) $("btnClose").focus();
    kickMasterClock();
  }

  function renderLightbox() {
    const item = state.lbList[state.lbIdx];
    if (!item) return;
    const body = $("lbBody");

    if (state.lbType === "gif") {
      const displayTitle = item.canonicalName || item.title || item.name;
      const fpsVal = item.rawFps || item.fps || 30;
      const fEval = item.framesEvaluated || item.framesExported || 1;
      const oursIsAnimated = Boolean(item.isAnimated) && (item.framesUnique || 1) > 1;
      const modes = getAvailableGifModes(item);
      if (!modes.includes(state.lbGifMode)) state.lbGifMode = modes[0];

      $("lbTitle").textContent = displayTitle + " (" + item.name + ") · " + item.width + "×" + item.height;
      const syncBtn = $("btnLbSync");
      if (syncBtn) syncBtn.style.display = "inline-block";
      $("btnCompare").style.display = modes.length > 1 ? "inline-block" : "none";
      const modeLabels = {
        official: "Mode: Official ⇄ Ours",
        triptych: "Mode: Triptych Diff",
        ours: "Mode: Ours Only",
      };
      $("btnCompare").textContent = modeLabels[state.lbGifMode] || "Switch View";
      const zoomLabel = state.lbZoom === 0 ? "Zoom: Fit" : "Zoom: " + state.lbZoom + "x";
      $("btnZoom").textContent = zoomLabel;

      const logicalW = item.width || item.officialWidth || 128;
      const logicalH = item.height || item.officialHeight || logicalW;
      const baseDisplayW = logicalW <= 64 ? logicalW * 2 : logicalW;
      const targetPx = Math.round(baseDisplayW * state.lbZoom);
      const sharedCanvasClass = state.lbZoom === 0 ? "showcase-gif sync-canvas lb-sync-canvas lb-fit-canvas" : "showcase-gif sync-canvas lb-sync-canvas";
      const sharedScaleStyle =
        state.lbZoom > 0
          ? ' style="width:' + targetPx + 'px;height:auto;aspect-ratio:' + logicalW + '/' + logicalH + ';max-width:none;max-height:none"'
          : "";

      const durActual = Number(item.actualDurationSec || 0).toFixed(2);
      const durExpected = Number(item.expectedDurationSec || 0).toFixed(2);
      const durDelta = Number(item.durationDeltaSec || 0).toFixed(3);
      const warnStaticMismatch = Boolean(item.officialIsAnimated && !oursIsAnimated);
      const warnIncomplete = item.fullDuration === false || fEval < item.framesTotal;
      const warnDrift = item.durationAligned === false || Number(item.durationDeltaSec || 0) > 0.025;
      const parity = classifyShowcaseParity(item);
      const oursChipLabel = oursIsAnimated
        ? "Ours · " + fEval + "/" + item.framesTotal + "f · " + durActual + "s @ " + fpsVal + "fps"
        : "Ours Static · " + (item.width || 0) + "×" + (item.height || 0);
      const playerBarHtml =
        '<div class="lb-player-bar">' +
        '<button id="btnLbPlayPause" class="btn" type="button" aria-pressed="' + (state.lbPaused ? "true" : "false") + '" title="Pause or resume playback (Shortcut: Space)">' + (state.lbPaused ? "▶ Play" : "⏸ Pause") + "</button>" +
        '<button id="btnLbPrevFrame" class="btn" type="button" title="Step back 1 frame (Shortcut: [)">◀ -1f</button>' +
        '<button id="btnLbNextFrame" class="btn" type="button" title="Step forward 1 frame (Shortcut: ])">+1f ▶</button>' +
        '<button id="btnLbRestart" class="btn" type="button" title="Sync restart Official and Ours to Frame 0">↻ Sync Restart</button>' +
        '<input id="lbFrameScrubber" class="lb-scrubber" type="range" min="0" max="0" value="0" step="1" aria-label="Frame Scrubber">' +
        '<span id="lbFrameReadout" class="lb-frame-readout">Frame 1 / 1</span>' +
        "</div>";
      const metaChips =
        '<div class="meta-row">' +
        '<span class="chip accent">' + (item.packTag === "w105" ? "W105B New" : item.packTag === "new50" ? "New v1.22" : "Classic 113") + "</span>" +
        '<span class="badge ' + esc(parity.parityClass) + '">' + esc(parity.parityLabel) + "</span>" +
        '<span class="badge ' + esc(parity.officialRefClass) + '">' + esc(parity.officialRefLabel) + "</span>" +
        '<span class="chip">' + item.width + "×" + item.height + " (render " + item.renderedWidth + "×" + item.renderedHeight + ")</span>" +
        '<span class="chip ' + (item.fullDuration ? "ok" : "") + '">' + fEval + "/" + item.framesTotal + "f · " + fpsVal + " FPS · " + durActual + "s / " + durExpected + "s (Δ" + durDelta + "s)</span>" +
        (item.officialSrc
          ? '<span class="chip ' + (item.officialIsAnimated ? "ok" : "") + '">' + esc(parity.officialRefLabel) + ": " + (item.officialFrames || 1) + "f · " + Number(item.officialDurationSec || 0).toFixed(2) + "s (" + esc(item.officialSource || "ref") + ")</span>"
          : "") +
        (warnStaticMismatch ? '<span class="chip bad">STATIC MISMATCH</span>' : "") +
        (warnIncomplete ? '<span class="chip" style="border-color:rgba(245,158,11,.5);color:#fbbf24">INCOMPLETE FRAMES</span>' : "") +
        (warnDrift ? '<span class="chip" style="border-color:rgba(245,158,11,.5);color:#fbbf24">DURATION DRIFT</span>' : "") +
        '<span class="chip ' + (item.exact ? "ok" : "") + '">RMSE ' + item.rmse.toFixed(3) + " · SSIM " + item.ssim.toFixed(4) + "</span>" +
        '<span class="chip">Match ' + (item.matchRatio * 100).toFixed(2) + "% (" + esc(item.oracleUsed) + ")</span>" +
        '<span class="chip">' + Math.round((item.byteLength || 0) / 1024) + " KB</span>" +
        "</div>";

      const tripFallbackStyle =
        state.lbZoom > 0
          ? ' style="width:' + Math.round(targetPx * 3) + 'px;max-width:none;max-height:none"'
          : "";

      if (state.lbGifMode === "official" && item.officialSrc) {
        const offChipCls = item.officialIsAnimated ? "chip ok" : "chip";
        const offChip = item.officialIsAnimated
          ? "Official Animated GIF · " + (item.officialFrames || 1) + "f · " + Number(item.officialDurationSec || 0).toFixed(2) + "s"
          : "Official Static Ref (" + (item.officialWidth || item.width) + "×" + (item.officialHeight || item.height) + ")";
        body.innerHTML =
          '<div class="compare-grid">' +
          '<div class="stage checker' + (state.lbZoom > 0 ? " zoomed" : "") + '">' +
          '<div class="' + offChipCls + '">' + offChip + "</div>" +
          '<canvas class="' + sharedCanvasClass + '" data-role="official" data-base-src="./' + esc(item.officialSrc) + '"' + sharedScaleStyle + ' aria-label="Official Reference"></canvas></div>' +
          '<div class="stage checker' + (state.lbZoom > 0 ? " zoomed" : "") + '">' +
          '<div class="chip accent">' + oursChipLabel + "</div>" +
          '<canvas class="' + sharedCanvasClass + '" data-role="ours" data-base-src="./' + esc(item.gifSrc) + '"' + sharedScaleStyle + ' aria-label="BitDance GIF"></canvas></div>' +
          "</div>" + playerBarHtml + metaChips;
      } else if (state.lbGifMode === "triptych" && item.triptychSrc) {
        body.innerHTML =
          '<div class="compare-grid">' +
          '<div class="stage checker' + (state.lbZoom > 0 ? " zoomed" : "") + '">' +
          '<div class="chip accent">' + oursChipLabel + "</div>" +
          '<canvas class="' + sharedCanvasClass + '" data-role="ours" data-base-src="./' + esc(item.gifSrc) + '"' + sharedScaleStyle + ' aria-label="GIF"></canvas></div>' +
          '<div class="stage' + (state.lbZoom > 0 ? " zoomed" : "") + '">' +
          '<div class="chip">Expected | Actual | 4x Diff Heatmap</div>' +
          '<img id="lbTriptychImg" class="showcase-gif" src="./' + esc(item.triptychSrc) + '"' + tripFallbackStyle + ' alt="Triptych"></div>' +
          "</div>" + playerBarHtml + metaChips;
        if (state.lbZoom > 0) {
          const tripImg = $("lbTriptychImg");
          if (tripImg) {
            const applyTripZoom = () => {
              if (tripImg.naturalWidth > 0) {
                tripImg.style.width = Math.round(tripImg.naturalWidth * state.lbZoom) + "px";
                tripImg.style.maxWidth = "none";
                tripImg.style.maxHeight = "none";
              }
            };
            if (tripImg.complete && tripImg.naturalWidth > 0) applyTripZoom();
            else tripImg.addEventListener("load", applyTripZoom, { once: true });
          }
        }
      } else {
        body.innerHTML =
          '<div class="stage checker' + (state.lbZoom > 0 ? " zoomed" : "") + '">' +
          '<div class="chip accent">' + oursChipLabel + "</div>" +
          '<canvas class="' + sharedCanvasClass + '" data-role="ours" data-base-src="./' + esc(item.gifSrc) + '"' + sharedScaleStyle + ' aria-label="GIF"></canvas></div>' + playerBarHtml + metaChips;
      }

      const btnPP = $("btnLbPlayPause");
      if (btnPP) {
        btnPP.addEventListener("click", () => {
          state.lbPaused = !state.lbPaused;
          btnPP.textContent = state.lbPaused ? "▶ Play" : "⏸ Pause";
          btnPP.setAttribute("aria-pressed", state.lbPaused ? "true" : "false");
          kickMasterClock();
        });
      }
      const btnPrevF = $("btnLbPrevFrame");
      if (btnPrevF) btnPrevF.addEventListener("click", () => stepLightboxFrame(-1));
      const btnNextF = $("btnLbNextFrame");
      if (btnNextF) btnNextF.addEventListener("click", () => stepLightboxFrame(1));
      const btnRestart = $("btnLbRestart");
      if (btnRestart) {
        btnRestart.addEventListener("click", () => {
          state.lbElapsedMs = 0;
          paintAllVisibleNow();
          kickMasterClock();
        });
      }
      const scrubber = $("lbFrameScrubber");
      if (scrubber) {
        scrubber.addEventListener("input", (e) => {
          state.lbPaused = true;
          if (btnPP) {
            btnPP.textContent = "▶ Play";
            btnPP.setAttribute("aria-pressed", "true");
          }
          seekLightboxToFrameIndex(e.target.value);
        });
      }

      const lbCanvases = Array.from(body.querySelectorAll("canvas.lb-sync-canvas"));
      Promise.all(lbCanvases.map((c) => loadMediaSequence(c.dataset.baseSrc))).then(() => {
        paintAllVisibleNow();
        kickMasterClock();
      });
      return;
    }

    // Platform Screenshot Lightbox
    const syncBtn = $("btnLbSync");
    if (syncBtn) syncBtn.style.display = "none";
    $("lbTitle").textContent = item.platformLabel + " · " + item.title + " (" + (item.width ? item.width + "×" + item.height : item.viewportKey) + ")";
    $("btnCompare").style.display = "inline-block";
    $("btnCompare").textContent = state.lbCompare ? "Single View" : "Side-by-Side Peer";
    $("btnZoom").textContent = state.lbZoom === 0 ? "1:1 Zoom" : "Fit View";

    if (!state.lbCompare) {
      body.innerHTML =
        '<div class="stage' + (state.lbZoom > 0 ? " zoomed" : "") + '">' +
        '<img src="./' + esc(item.src) + '" alt="' + esc(item.title) + '">' +
        '<div class="meta-row">' +
        '<span class="chip">' + esc(item.platformLabel) + "</span>" +
        '<span class="chip">' + (item.width ? item.width + "×" + item.height : esc(item.viewportKey)) + "</span>" +
        '<span class="chip">' + Math.round((item.byteLength || 0) / 1024) + " KB</span>" +
        (item.triggerMs ? '<span class="chip">Render ' + item.triggerMs + " ms</span>" : "") +
        '<span class="chip ok">Settled · Zero Overflow</span>' +
        "</div></div>";
      return;
    }

    const peer =
      state.data.screenshots.find((s) => s.platform !== item.platform && s.stepId === item.stepId && s.viewportKey === item.viewportKey) ||
      state.data.screenshots.find((s) => s.platform !== item.platform && s.stepId === item.stepId) ||
      item;

    body.innerHTML =
      '<div class="compare-grid">' +
      '<div class="stage' + (state.lbZoom > 0 ? " zoomed" : "") + '"><div class="chip">' + esc(item.platformLabel + " · " + item.viewportKey) + "</div>" +
      '<img src="./' + esc(item.src) + '" alt="Left"></div>' +
      '<div class="stage' + (state.lbZoom > 0 ? " zoomed" : "") + '"><div class="chip">' + esc(peer.platformLabel + " · " + peer.viewportKey) + "</div>" +
      '<img src="./' + esc(peer.src) + '" alt="Right"></div>' +
      "</div>";
  }

  function renderKpis() {
    const s = state.data.summary;
    const active = state.data.platforms.filter((p) => p.status !== "MISSING");
    const avgFps = active.length ? (active.reduce((a, p) => a + (p.perf.playbackFps || 60), 0) / active.length).toFixed(1) : "—";
    const maxP95 = active.length ? Math.max(...active.map((p) => p.perf.jsTurnP95Ms || 0)).toFixed(2) : "—";
    const conf = state.data.conformance;
    $("kpiGrid").innerHTML = [
      { label: "Control Traversal Coverage", val: s.controlCoveragePct + "%", sub: s.controlsVisited + " / " + s.controlsTotal + " controls · " + s.scenariosPassed + "/" + s.scenariosTotal + " scenarios" },
      { label: "Zero-Crash & Layout Hygiene", val: s.runtimeExceptions === 0 && s.overflowCount === 0 ? "CLEAN" : s.runtimeExceptions + " ERR / " + s.overflowCount + " OVF", sub: s.checksPassed + " / " + s.checksTotal + " assertions passed" },
      { label: "Cross-Platform Smoothness", val: avgFps + " FPS", sub: "Worst JS Turn P95: " + maxP95 + " ms · 60FPS target" },
      { label: "All " + (s.showcaseGifsTotal || 163) + " Showcase GIFs" + (s.showcaseGifsCarriedForward ? " (Fallback)" : ""), val: (s.showcaseGifsTotal || 0) + " / " + Math.max(163, s.showcaseGifsTotal || 0), sub: s.showcaseGifsCarriedForward ? "Carried forward from Run #" + (s.showcaseGifsSourceRunId || "prior") + " (current run produced 0)" : conf ? "EXACT " + (conf.totalExactCount ?? "—") + " · RMSE " + (conf.allMeanRmse ?? "—") + " · SSIM " + (conf.allMeanSsim ?? "—") : "Pixel-crisp LCT GIF89a" },
    ]
      .map((k) => '<div class="kpi"><div class="kpi-label">' + esc(k.label) + '</div><div class="kpi-val">' + esc(k.val) + '</div><div class="kpi-sub">' + esc(k.sub) + "</div></div>")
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
        return (
          '<div class="bar-row">' +
          '<div class="mono">' + esc(r.label) + "</div>" +
          '<div class="bar-track"><div class="bar-fill' + (isWarn ? " warn" : "") + '" style="width:' + (r.status === "MISSING" ? 0 : pct) + '%"></div></div>' +
          '<div class="bar-val">' + (r.status === "MISSING" ? "—" : r.val + " " + cfg.unit) + "</div></div>"
        );
      })
      .join("");
  }

  function renderConformancePanel() {
    const c = state.data.conformance;
    const b = state.data.bptrSummary;
    const parts = [];
    if (c) {
      const totalProj = 163 + Number(c.w105Count || 0);
      parts.push(
        '<div style="margin-bottom:14px"><div class="kpi-label">' + totalProj + '-Project Pixel-Composer Conformance</div>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;font-size:12px">' +
          '<div>Classic 113 EXACT<br><b class="mono">' + esc(c.classicCombinedExact ?? "—") + "</b></div>" +
          '<div>Det 0px EXACT<br><b class="mono">' + esc(c.classicDetExact ?? "—") + " / " + esc(c.classicDetTotal ?? "—") + "</b></div>" +
          '<div>Classic Mean RMSE<br><b class="mono">' + esc(c.allMeanRmse ?? "—") + "</b></div>" +
          '<div>Classic Mean SSIM<br><b class="mono">' + esc(c.allMeanSsim ?? "—") + "</b></div>" +
          '<div>New50 Mean RMSE<br><b class="mono">' + esc(c.new50MeanRmse ?? "—") + "</b></div>" +
          '<div>New50 Mean SSIM<br><b class="mono">' + esc(c.new50MeanSsim ?? "—") + "</b></div>" +
          (Number(c.w105Count || 0) > 0
            ? '<div>W105B (' + esc(c.w105Count) + ') Mean RMSE<br><b class="mono">' + esc(c.w105MeanRmse ?? "—") + "</b></div>" +
              '<div>W105B (' + esc(c.w105Count) + ') Mean SSIM<br><b class="mono">' + esc(c.w105MeanSsim ?? "—") + "</b></div>"
            : "") +
          "</div></div>",
      );
    }
    if (b) {
      parts.push(
        '<div style="padding-top:10px;border-top:1px solid var(--border)"><div class="kpi-label">BPTR 360° Turnaround Quality Gate</div>' +
          '<div style="margin-top:6px;font-size:12px" class="mono">Angles: ' + esc((b.anglesCaptured || []).join("°, ")) + "° · Avg " + b.avg + "ms / P95 " + b.p95 + "ms</div></div>",
      );
    }
    $("conformanceBody").innerHTML = parts.join("") || '<div class="sub">Waiting for conformance report.</div>';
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
        ? '<tr><td colspan="6" class="empty">No assertions match filters.</td></tr>'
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
    document.querySelectorAll(".nav-tab").forEach((b) => b.addEventListener("click", () => setActiveView(b.dataset.view)));
    window.addEventListener("hashchange", () => setActiveView(resolveInitialView()));
    $("historySelect").addEventListener("change", (e) => {
      if (e.target.value) window.location.href = e.target.value;
    });
    $("gifSearch").addEventListener("input", (e) => {
      state.gifQuery = e.target.value;
      renderGifWall();
    });
    $("gifSort").addEventListener("change", (e) => {
      state.gifSort = e.target.value;
      renderGifWall();
    });
    if ($("btnGifCompareToggle")) {
      $("btnGifCompareToggle").addEventListener("click", () => {
        state.gifCompareMode = !state.gifCompareMode;
        renderGifWall();
      });
    }
    if ($("gifCompareModeGroup")) {
      $("gifCompareModeGroup").querySelectorAll(".seg-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          setCompareMode(btn.dataset.compareMode);
        });
      });
    }
    if ($("gifOverlayOpacity")) {
      $("gifOverlayOpacity").addEventListener("input", (e) => {
        const val = Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0)));
        state.overlayOpacity = val;
        const opVal = $("gifOverlayOpacityVal");
        if (opVal) opVal.textContent = val + "%";
        paintAllVisibleNow();
      });
    }
    if ($("btnGifPlayPause")) {
      $("btnGifPlayPause").addEventListener("click", () => {
        state.gifPaused = !state.gifPaused;
        syncWallPlayPauseButton();
        kickMasterClock();
      });
    }
    if ($("btnGifPrevFrame")) {
      $("btnGifPrevFrame").addEventListener("click", () => stepWallFrame(-1));
    }
    if ($("btnGifNextFrame")) {
      $("btnGifNextFrame").addEventListener("click", () => stepWallFrame(1));
    }
    if ($("btnGifSyncAll")) {
      $("btnGifSyncAll").addEventListener("click", () => {
        resetGlobalClockToZero();
      });
    }
    if ($("btnGifResetFilters")) {
      $("btnGifResetFilters").addEventListener("click", () => {
        resetGifFilters();
      });
    }
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        stopMasterClock();
      } else {
        lastRafTs = 0;
        kickMasterClock();
      }
    });
    if ($("gifWallScrubber")) {
      $("gifWallScrubber").addEventListener("input", (e) => {
        state.gifPaused = true;
        syncWallPlayPauseButton();
        seekWallToFrameIndex(e.target.value);
      });
    }
    if ($("btnLbSync")) {
      $("btnLbSync").addEventListener("click", () => {
        state.lbElapsedMs = 0;
        paintAllVisibleNow();
        kickMasterClock();
      });
    }
    $("perfTabs").querySelectorAll(".tab").forEach((t) =>
      t.addEventListener("click", () => {
        state.metricTab = t.dataset.tab;
        $("perfTabs").querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === t));
        renderPerfChart();
      }),
    );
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
    $("btnClose").addEventListener("click", () => closeLightbox());
    $("btnCompare").addEventListener("click", () => {
      if (state.lbType === "gif") {
        const item = state.lbList[state.lbIdx];
        const modes = getAvailableGifModes(item);
        const nextIdx = (modes.indexOf(state.lbGifMode) + 1) % modes.length;
        state.lbGifMode = modes[nextIdx];
        state.lbCompare = state.lbGifMode !== "ours";
      } else {
        state.lbCompare = !state.lbCompare;
      }
      renderLightbox();
    });
    $("btnZoom").addEventListener("click", () => {
      if (state.lbType === "gif") {
        const cycle = [0, 1, 2, 4];
        state.lbZoom = cycle[(cycle.indexOf(state.lbZoom) + 1) % cycle.length];
      } else {
        state.lbZoom = state.lbZoom === 0 ? 1 : 0;
      }
      renderLightbox();
    });
    $("btnPrev").addEventListener("click", () => {
      if (!state.lbList.length) return;
      state.lbIdx = (state.lbIdx - 1 + state.lbList.length) % state.lbList.length;
      state.lbElapsedMs = 0;
      renderLightbox();
    });
    $("btnNext").addEventListener("click", () => {
      if (!state.lbList.length) return;
      state.lbIdx = (state.lbIdx + 1) % state.lbList.length;
      state.lbElapsedMs = 0;
      renderLightbox();
    });
    $("lightboxModal").addEventListener("click", (e) => {
      if (e.target === $("lightboxModal")) closeLightbox();
    });
    const isTypingTarget = (target) => {
      if (!target || typeof target !== "object") return false;
      const tag = String(target.tagName || "").toUpperCase();
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return true;
      return Boolean(target.isContentEditable);
    };
    window.addEventListener("keydown", (e) => {
      const lbOpen = $("lightboxModal") && $("lightboxModal").classList.contains("open");
      if (e.key === "Escape") {
        if (lbOpen) {
          e.preventDefault();
          closeLightbox();
          return;
        }
        const activeEl = document.activeElement;
        if (activeEl && (activeEl.id === "gifSearch" || activeEl.id === "tblSearch" || (activeEl.tagName === "INPUT" && activeEl.type === "search"))) {
          e.preventDefault();
          if (activeEl.id === "gifSearch" && state.gifQuery) {
            activeEl.value = "";
            state.gifQuery = "";
            renderGifWall();
          } else if (activeEl.id === "tblSearch" && state.tblQuery) {
            activeEl.value = "";
            state.tblQuery = "";
            renderChecksTable();
          }
          activeEl.blur();
          return;
        }
        if (state.activeView === "showcase-gifs" && state.gifQuery) {
          e.preventDefault();
          const gs = $("gifSearch");
          if (gs) gs.value = "";
          state.gifQuery = "";
          renderGifWall();
        } else if (state.activeView === "performance" && state.tblQuery) {
          e.preventDefault();
          const ts = $("tblSearch");
          if (ts) ts.value = "";
          state.tblQuery = "";
          renderChecksTable();
        }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;

      if (lbOpen) {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          $("btnPrev").click();
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          $("btnNext").click();
        } else if (e.key === "[" && state.lbType === "gif") {
          e.preventDefault();
          stepLightboxFrame(-1);
        } else if (e.key === "]" && state.lbType === "gif") {
          e.preventDefault();
          stepLightboxFrame(1);
        } else if (e.key === " " && state.lbType === "gif" && !e.defaultPrevented && !["BUTTON", "INPUT", "SELECT", "TEXTAREA", "A"].includes(e.target?.tagName)) {
          e.preventDefault();
          const btnPP = $("btnLbPlayPause");
          if (btnPP) btnPP.click();
        }
        return;
      }

      if (e.key === "/") {
        e.preventDefault();
        if (state.activeView === "performance") {
          const ts = $("tblSearch");
          if (ts) {
            ts.focus();
            if (typeof ts.select === "function") ts.select();
          }
        } else {
          if (state.activeView !== "showcase-gifs") setActiveView("showcase-gifs");
          const gs = $("gifSearch");
          if (gs) {
            gs.focus();
            if (typeof gs.select === "function") gs.select();
          }
        }
        return;
      }
      if (e.key === "1") {
        e.preventDefault();
        setActiveView("matrix");
        return;
      }
      if (e.key === "2") {
        e.preventDefault();
        setActiveView("showcase-gifs");
        return;
      }
      if (e.key === "3") {
        e.preventDefault();
        setActiveView("performance");
        return;
      }
      if (state.activeView === "showcase-gifs") {
        const lk = String(e.key || "").toLowerCase();
        if (lk === "v") {
          e.preventDefault();
          setCompareMode("side-by-side");
          return;
        }
        if (lk === "o") {
          e.preventDefault();
          setCompareMode("overlay");
          return;
        }
        if (lk === "d") {
          e.preventDefault();
          setCompareMode("diff");
          return;
        }
        if (lk === "s") {
          e.preventDefault();
          cycleGifSort();
          return;
        }
        if (e.key === " ") {
          if (e.defaultPrevented) return;
          const interactive =
            e.target && typeof e.target.closest === "function"
              ? e.target.closest('button, a, summary, [role="button"]')
              : null;
          if (interactive) return;
          e.preventDefault();
          state.gifPaused = !state.gifPaused;
          syncWallPlayPauseButton();
          kickMasterClock();
          return;
        }
        if (e.key === "ArrowLeft" || e.key === "[") {
          e.preventDefault();
          stepWallFrame(-1);
          return;
        }
        if (e.key === "ArrowRight" || e.key === "]") {
          e.preventDefault();
          stepWallFrame(1);
          return;
        }
      }
    });
  }

  init().catch((err) => {
    document.body.innerHTML = '<div class="wrap"><div class="banner"><h2>Dashboard Load Error</h2><pre>' + esc(err) + "</pre></div></div>";
  });
})();
`;
}

export function buildDashboardHtml({ title = "BitDance Studio — Cross-Platform Acceptance & 163 Showcase GIF Workbench" } = {}) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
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
            <h1 class="title">BitDance Studio · Cross-Platform Acceptance Workbench</h1>
            <div class="sub">Aligned Feature × Platform Matrix · Host OS Vector Fonts · All 163 Showcase Animated GIFs</div>
          </div>
        </div>
        <div class="banner-actions">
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

    <nav class="primary-nav" role="tablist" aria-label="Workbench Views">
      <button class="nav-tab active" role="tab" aria-selected="true" data-view="matrix" title="Feature × Platform Matrix (Shortcut: 1)">Feature × Platform Matrix <span id="navMatrixCount" class="nav-count">—</span><kbd class="nav-kbd" aria-hidden="true">1</kbd></button>
      <button class="nav-tab" role="tab" aria-selected="false" data-view="showcase-gifs" title="All 163 Showcase GIFs &amp; Pixel Diff (Shortcut: 2)">All 163 Showcase GIFs &amp; Pixel Diff <span id="navGifsCount" class="nav-count">—</span><kbd class="nav-kbd" aria-hidden="true">2</kbd></button>
      <button class="nav-tab" role="tab" aria-selected="false" data-view="performance" title="Benchmarks &amp; Assertions (Shortcut: 3)">Performance &amp; Assertions <span id="navPerfCount" class="nav-count">—</span><kbd class="nav-kbd" aria-hidden="true">3</kbd></button>
    </nav>

    <div id="platformStrip" class="plat-strip"></div>

    <!-- VIEW 1: Feature × Platform Aligned Matrix -->
    <section id="view-matrix" class="view-pane active">
      <div id="vpBar" class="vp-bar"></div>
      <div id="matrixContainer" class="matrix-wrap"></div>
      <details class="diag-drawer">
        <summary id="diagSummary">Diagnostic / Stress Captures</summary>
        <div id="diagGrid" class="diag-grid"></div>
      </details>
    </section>

    <!-- VIEW 2: All 163 Showcase Animated GIFs & Pixel Diff -->
    <section id="view-showcase-gifs" class="view-pane">
      <div id="gifFallbackBanner" class="fallback-banner" role="status" aria-live="polite"></div>
      <div class="filters">
        <div id="gifFilterPills" style="display:flex;gap:6px;flex-wrap:wrap"></div>
        <button id="btnGifCompareToggle" class="btn primary" type="button" aria-pressed="true">Compare: Official ⇄ Ours</button>
        <select id="gifSort" aria-label="Sort Showcases">
          <option value="default">Sort: Default</option>
          <option value="rmse_desc">Sort: RMSE High → Low</option>
          <option value="exact_first">Sort: Exact 0px First</option>
          <option value="animated_first">Sort: Animated First</option>
          <option value="name_asc">Sort: Name A → Z</option>
          <option value="frames_desc">Sort: Most Frames</option>
          <option value="size_desc">Sort: Largest GIF</option>
        </select>
        <input id="gifSearch" type="search" placeholder="Search 163 showcases... (press /)" aria-label="Search showcases" title="Focus search (Shortcut: /), press Esc to clear">
        <span id="gifCountLabel" class="chip">0 / 163</span>
      </div>
      <div id="gifTransportBar" class="gif-transport-bar" role="region" aria-label="Synchronized Showcase Playback Controls">
        <div id="gifCompareModeGroup" class="compare-seg" role="group" aria-label="Visual Compare Mode">
          <button class="seg-btn active" type="button" data-compare-mode="side-by-side" aria-pressed="true" title="Side-by-Side Official vs Ours (Shortcut: V)">Side-by-Side</button>
          <button class="seg-btn" type="button" data-compare-mode="overlay" aria-pressed="false" title="50% Onion-Skin Overlay 叠图 (Shortcut: O)">Overlay 50% 叠图</button>
          <button class="seg-btn" type="button" data-compare-mode="diff" aria-pressed="false" title="Amplified |Official - Ours| Diff Highlight (Shortcut: D)">Diff Highlight</button>
        </div>
        <label id="gifOverlayOpacityWrap" class="overlay-opacity-ctrl" for="gifOverlayOpacity" style="display:none">
          <span class="overlay-opacity-lbl">Opacity</span>
          <input id="gifOverlayOpacity" class="overlay-opacity-slider" type="range" min="0" max="100" value="50" step="1" aria-label="Overlay opacity percentage">
          <span id="gifOverlayOpacityVal" class="mono overlay-opacity-val">50%</span>
        </label>
        <button id="btnGifPlayPause" class="btn" type="button" aria-pressed="false" title="Pause or resume all synchronized showcases (Shortcut: Space)">⏸ Pause All</button>
        <button id="btnGifPrevFrame" class="btn" type="button" aria-label="Step back 1 frame" title="Auto-pause &amp; step visible showcases back 1 frame (Shortcuts: ← or [)">◀ -1f</button>
        <button id="btnGifNextFrame" class="btn" type="button" aria-label="Step forward 1 frame" title="Auto-pause &amp; step visible showcases forward 1 frame (Shortcuts: → or ])">+1f ▶</button>
        <button id="btnGifSyncAll" class="btn" type="button" aria-label="Reset all visible showcases to Frame 0" title="Reset all visible showcases to Frame 0">↻ Reset f0</button>
        <input id="gifWallScrubber" class="lb-scrubber gif-wall-scrubber" type="range" min="0" max="0" value="0" step="1" aria-label="Shared showcase timeline scrubber">
        <span id="gifWallFrameReadout" class="lb-frame-readout gif-wall-readout">Frame 1 / 1 · 0%</span>
        <span id="gifStickyCount" class="chip accent gif-sticky-count" aria-live="polite">0 / 163</span>
        <button id="btnGifResetFilters" class="pill gif-reset-pill" type="button" title="Reset all showcase filters, search query, and sort order">Reset Filters</button>
        <span class="kbd-hints" aria-hidden="true"><kbd>V</kbd>Side <kbd>O</kbd>Overlay <kbd>D</kbd>Diff <kbd>S</kbd>Sort <kbd>Space</kbd>Play/Pause <kbd>←</kbd><kbd>→</kbd>Step <kbd>/</kbd>Search <kbd>1</kbd>–<kbd>3</kbd>Tabs <kbd>Esc</kbd>Close</span>
      </div>
      <div id="gifGrid" class="gif-grid compare-mode"></div>
    </section>

    <!-- VIEW 3: Performance & Assertions -->
    <section id="view-performance" class="view-pane">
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
      <div class="filters">
        <select id="tblPlat"></select>
        <select id="tblStatus">
          <option value="all">All Statuses</option>
          <option value="PASS">PASS Only</option>
          <option value="FAIL">FAIL Only</option>
        </select>
        <input id="tblSearch" type="search" placeholder="Search assertion, route, scenario... (press /)" title="Focus search (Shortcut: /), press Esc to clear">
        <span id="checksCount" class="chip">0 assertions</span>
      </div>
      <div class="table-wrap">
        <table class="data-tbl">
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
        <strong id="lbTitle">Inspector</strong>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button id="btnPrev" class="btn" title="Previous item (Shortcut: ←)">← Prev</button>
          <button id="btnNext" class="btn" title="Next item (Shortcut: →)">Next →</button>
          <button id="btnLbSync" class="btn" type="button" style="display:none" title="Sync restart Official and Ours to Frame 0">↻ Sync Replay</button>
          <button id="btnZoom" class="btn">1:1 Zoom</button>
          <button id="btnCompare" class="btn primary">Side-by-Side</button>
          <button id="btnClose" class="btn" title="Close inspector (Shortcut: Esc)">✕ Close</button>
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

function copyDirClean(src, dst, skipDirNames = null) {
  if (!existsSync(src)) return;
  mkdirSync(dst, { recursive: true });
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const s = join(src, entry.name);
    const d = join(dst, entry.name);
    if (entry.isDirectory()) {
      if (skipDirNames && skipDirNames.has(entry.name)) continue;
      copyDirClean(s, d, skipDirNames);
    } else if (PUBLIC_ALLOWED_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      copyFileSync(s, d);
    }
  }
}

function stripParentPrefix(relPath) {
  let s = String(relPath || "").replaceAll("\\", "/").trim();
  while (s.startsWith("../")) s = s.slice(3);
  return s.replace(/^\/+/, "");
}

export function resolvePriorShowcaseGifs({ existingSiteDir = "", effectiveHistoryDir = "" } = {}) {
  const candidates = [];
  if (existingSiteDir && existsSync(existingSiteDir)) {
    const rootData = readJsonIfExists(join(existingSiteDir, "data", "latest.json"));
    if (rootData) {
      candidates.push({
        data: rootData,
        gifsRootCandidates: [join(existingSiteDir, "showcase-gifs")],
      });
    }
  }
  if (effectiveHistoryDir && existsSync(effectiveHistoryDir)) {
    const histIdx = readJsonIfExists(join(effectiveHistoryDir, "index.json"));
    const orderedIds = [];
    if (Array.isArray(histIdx?.snapshots)) {
      for (const s of histIdx.snapshots) {
        if (s?.id && s.id !== "latest") orderedIds.push(String(s.id));
      }
    }
    for (const ent of readdirSync(effectiveHistoryDir, { withFileTypes: true })) {
      if (ent.isDirectory() && !orderedIds.includes(ent.name)) {
        orderedIds.push(ent.name);
      }
    }
    for (const id of orderedIds) {
      const snapDir = join(effectiveHistoryDir, id);
      const snapData = readJsonIfExists(join(snapDir, "data", "latest.json"));
      if (!snapData) continue;
      const gifsRootCandidates = [];
      if (existsSync(join(snapDir, "showcase-gifs"))) {
        gifsRootCandidates.push(join(snapDir, "showcase-gifs"));
      }
      if (existingSiteDir && existsSync(join(existingSiteDir, "showcase-gifs"))) {
        gifsRootCandidates.push(join(existingSiteDir, "showcase-gifs"));
      }
      candidates.push({ data: snapData, gifsRootCandidates });
    }
  }

  for (const cand of candidates) {
    const rawItems = Array.isArray(cand.data?.showcaseGifs) ? cand.data.showcaseGifs : [];
    if (rawItems.length === 0) continue;
    for (const gifsRoot of cand.gifsRootCandidates) {
      if (!gifsRoot || !existsSync(gifsRoot)) continue;
      const resolveRelIfPresent = (rawPath) => {
        if (!rawPath) return null;
        const clean = stripParentPrefix(rawPath);
        if (!clean.startsWith("showcase-gifs/")) return null;
        const sub = clean.slice("showcase-gifs/".length);
        return existsSync(join(gifsRoot, sub)) ? clean : null;
      };
      const verifiedItems = [];
      for (const item of rawItems) {
        const gifSrc = resolveRelIfPresent(item.gifSrc);
        if (!gifSrc) continue;
        verifiedItems.push({
          ...item,
          gifSrc,
          triptychSrc: resolveRelIfPresent(item.triptychSrc),
          officialSrc: resolveRelIfPresent(item.officialSrc),
          carriedForward: true,
        });
      }
      if (verifiedItems.length === 0) continue;

      const prevFb = cand.data.showcaseGifsFallback?.carriedForward ? cand.data.showcaseGifsFallback : null;
      const sourceRunId = String(prevFb?.sourceRunId || cand.data.runId || "prior");
      const sourceCommitSha = String(prevFb?.sourceCommitSha || cand.data.commitSha || "unknown");
      const sourceCommitShort = String(
        prevFb?.sourceCommitShort ||
          cand.data.commitShort ||
          (sourceCommitSha !== "unknown" ? sourceCommitSha.slice(0, 12) : "unknown"),
      );
      const sourceTimestamp = String(prevFb?.sourceTimestamp || cand.data.timestamp || "");

      return {
        gifsRoot,
        items: verifiedItems,
        fallback: {
          carriedForward: true,
          reason: "Current run produced 0 showcase GIFs; carried forward from prior deployed snapshot.",
          sourceRunId,
          sourceCommitSha,
          sourceCommitShort,
          sourceTimestamp,
          count: verifiedItems.length,
        },
      };
    }
  }
  return null;
}

function applyCarriedForwardShowcaseGifs(data, prior) {
  if (!prior || !Array.isArray(prior.items) || prior.items.length === 0) return data;
  data.showcaseGifs = prior.items;
  data.showcaseGifsFallback = prior.fallback;
  data.summary.showcaseGifsTotal = prior.items.length;
  data.summary.showcaseGifsCarriedForward = true;
  data.summary.showcaseGifsSourceRunId = prior.fallback.sourceRunId;
  return data;
}

function rewriteSnapshotGifLinks(data) {
  if (!Array.isArray(data?.showcaseGifs) || data.showcaseGifs.length === 0) return data;
  return {
    ...data,
    showcaseGifs: data.showcaseGifs.map((g) => ({
      ...g,
      gifSrc: g.gifSrc && !g.gifSrc.startsWith("../../") ? `../../${g.gifSrc}` : g.gifSrc,
      triptychSrc:
        g.triptychSrc && g.triptychSrc.startsWith("showcase-gifs/")
          ? `../../${g.triptychSrc}`
          : g.triptychSrc,
      officialSrc:
        g.officialSrc && g.officialSrc.startsWith("showcase-gifs/")
          ? `../../${g.officialSrc}`
          : g.officialSrc,
    })),
  };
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
    copyFileSync(join(existingSiteDir, "index.html"), join(absOut, "index.html"));
    copyDirClean(join(existingSiteDir, "assets"), join(absOut, "assets"));
    copyDirClean(join(existingSiteDir, "data"), join(absOut, "data"));
    copyDirClean(join(existingSiteDir, "screenshots"), join(absOut, "screenshots"));
    const rootHasShowcaseGifs = existsSync(join(existingSiteDir, "showcase-gifs"));
    if (rootHasShowcaseGifs) {
      copyDirClean(join(existingSiteDir, "showcase-gifs"), join(absOut, "showcase-gifs"));
    }

    data = aggregateAcceptanceData({
      inputDir,
      outDir: snapDir,
      copyShowcaseGifs: !rootHasShowcaseGifs,
      runId,
      runUrl,
      commitSha,
      releaseTag,
      repo,
      timestamp,
    });
    if (data.showcaseGifs.length === 0) {
      const priorGifs = resolvePriorShowcaseGifs({ existingSiteDir, effectiveHistoryDir });
      if (priorGifs) {
        if (!existsSync(join(absOut, "showcase-gifs"))) {
          copyDirClean(priorGifs.gifsRoot, join(absOut, "showcase-gifs"));
        }
        applyCarriedForwardShowcaseGifs(data, priorGifs);
      }
    }
    const snapData = existsSync(join(absOut, "showcase-gifs")) ? rewriteSnapshotGifLinks(data) : data;
    writeFileSync(join(snapDir, "assets", "dashboard.css"), css, "utf8");
    writeFileSync(join(snapDir, "assets", "dashboard.js"), js, "utf8");
    writeFileSync(join(snapDir, "index.html"), html, "utf8");
    writeFileSync(join(snapDir, "data", "latest.json"), `${JSON.stringify(snapData, null, 2)}\n`, "utf8");
  } else {
    mkdirSync(join(absOut, "assets"), { recursive: true });
    mkdirSync(join(absOut, "data"), { recursive: true });

    data = aggregateAcceptanceData({
      inputDir,
      outDir: absOut,
      copyShowcaseGifs: true,
      runId,
      runUrl,
      commitSha,
      releaseTag,
      repo,
      timestamp,
    });

    // If the current run produced 0 showcase GIFs (e.g. partial failure), carry forward
    // existing showcase-gifs/ & verified metadata from the prior deployed gh-pages snapshot
    // (clearly tagged as carried-forward / fallback without masking any gate failure).
    if (data.showcaseGifs.length === 0) {
      const priorGifs = resolvePriorShowcaseGifs({ existingSiteDir, effectiveHistoryDir });
      if (priorGifs) {
        if (!existsSync(join(absOut, "showcase-gifs"))) {
          copyDirClean(priorGifs.gifsRoot, join(absOut, "showcase-gifs"));
        }
        applyCarriedForwardShowcaseGifs(data, priorGifs);
      } else if (
        !existsSync(join(absOut, "showcase-gifs")) &&
        existingSiteDir &&
        existsSync(join(existingSiteDir, "showcase-gifs"))
      ) {
        copyDirClean(join(existingSiteDir, "showcase-gifs"), join(absOut, "showcase-gifs"));
      }
    }

    writeFileSync(join(absOut, "assets", "dashboard.css"), css, "utf8");
    writeFileSync(join(absOut, "assets", "dashboard.js"), js, "utf8");
    writeFileSync(join(absOut, "index.html"), html, "utf8");
    writeFileSync(join(absOut, "data", "latest.json"), `${JSON.stringify(data, null, 2)}\n`, "utf8");

    // Deduplicate showcase-gifs/ in history snapshot: point back to root ../../showcase-gifs/
    const snapData = rewriteSnapshotGifLinks(data);
    writeFileSync(join(snapDir, "assets", "dashboard.css"), css, "utf8");
    writeFileSync(join(snapDir, "assets", "dashboard.js"), js, "utf8");
    writeFileSync(join(snapDir, "index.html"), html, "utf8");
    writeFileSync(join(snapDir, "data", "latest.json"), `${JSON.stringify(snapData, null, 2)}\n`, "utf8");
    copyDirClean(join(absOut, "screenshots"), join(snapDir, "screenshots"));
  }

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

  const rootHasFinalShowcaseGifs = existsSync(join(absOut, "showcase-gifs"));
  const skipOldGifDirs = rootHasFinalShowcaseGifs ? new Set(["showcase-gifs"]) : null;
  for (const old of mergedHistory) {
    if (old.id === "latest" || old.id === snapshotId) continue;
    if (effectiveHistoryDir) {
      const srcSnap = join(effectiveHistoryDir, old.id);
      const dstSnap = join(absOut, "history", old.id);
      if (existsSync(srcSnap)) {
        copyDirClean(srcSnap, dstSnap, skipOldGifDirs);
        if (rootHasFinalShowcaseGifs) {
          const oldDataPath = join(dstSnap, "data", "latest.json");
          const oldData = readJsonIfExists(oldDataPath);
          if (oldData && Array.isArray(oldData.showcaseGifs) && oldData.showcaseGifs.length > 0) {
            const rewritten = rewriteSnapshotGifLinks(oldData);
            writeFileSync(oldDataPath, `${JSON.stringify(rewritten, null, 2)}\n`, "utf8");
          }
        }
      }
    }
  }

  writeFileSync(join(absOut, "history", "index.json"), `${JSON.stringify({ snapshots: mergedHistory }, null, 2)}\n`, "utf8");
  const snapRelativeHistory = mergedHistory.map((h) => ({
    ...h,
    url: h.id === "latest" ? "../../index.html" : `../${h.id}/index.html`,
  }));
  mkdirSync(join(snapDir, "history"), { recursive: true });
  writeFileSync(join(snapDir, "history", "index.json"), `${JSON.stringify({ snapshots: snapRelativeHistory }, null, 2)}\n`, "utf8");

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
      `[acceptance-dashboard] Built ${res.data.overallStatus} (${res.data.summary.platformsPassed}/${res.data.summary.platformsTotal} platforms, ${res.data.summary.screenshotsTotal} screenshots, ${res.data.summary.showcaseGifsTotal} showcase GIFs, ${res.whitelistAudit.checkedFiles} whitelisted files).`,
    );
  }
}

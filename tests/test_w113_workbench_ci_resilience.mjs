#!/usr/bin/env node
/**
 * W113 Acceptance Workbench CI Resilience, Showcase GIF Carry-Forward & Hero Pill Styling Suite
 * (`tests/test_w113_workbench_ci_resilience.mjs`).
 *
 * Verifies:
 *  - W113-1: `.github/workflows/acceptance-dashboard.yml` valid YAML, `always()` artifact uploads
 *    on Windows probe, non-skipping downstream jobs (`probe-macos-ios-arm64`, `probe-linux-conformance`,
 *    `probe-web-wasm`, `probe-android-arm64`) gated by `source_sha`/asset-ready outputs, while
 *    preserving strict failure enforcement in `aggregate-and-deploy-gh-pages`.
 *  - W113-2: CSS/HTML/JS safeguards for dark glass `#historySelect` & `#runLink` hero pills
 *    (`color-scheme: dark`, `appearance: none`, dark background/high-contrast text) and fallback banner.
 *  - W113-3: Showcase GIF carry-forward fallback when current run produces 0 GIFs (both direct prior
 *    root carry-forward and deep history-snapshot recovery), strictly preserving `ACCEPTANCE GATE FAILED`
 *    verdict and passing `--audit-dir` public whitelist gate.
 *  - W113-4: Headless Chrome CDP live DOM & WCAG AA contrast checks across `prefers-color-scheme: light`
 *    and `prefers-color-scheme: dark` at 360x800, 390x844, 1280x800, and 1920x1080.
 */

import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import {
  accessSync,
  constants as fsConstants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  buildAcceptanceDashboard,
  buildDashboardCss,
  buildDashboardHtml,
  buildDashboardJs,
  resolvePriorShowcaseGifs,
} from "../scripts/build_acceptance_dashboard.mjs";

const HTTP_SCHEME = "http" + "://";
const WS_SCHEME = "ws" + "://";
const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

function encodeMinimalGif(rgb = [79, 140, 255]) {
  const [r, g, b] = rgb;
  return Buffer.from([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, // GIF89a
    0x02, 0x00, 0x02, 0x00, // 2x2
    0x80, 0x00, 0x00, // GCT 2 colors
    r, g, b, 0x10, 0x16, 0x22, // 2-entry palette
    0x2c, 0x00, 0x00, 0x00, 0x00, 0x02, 0x00, 0x02, 0x00, 0x00, // Image Descriptor
    0x02, 0x02, 0x44, 0x01, 0x00, // LZW data
    0x3b, // Trailer
  ]);
}

function isExecutableFile(filePath) {
  if (!filePath) return false;
  try {
    accessSync(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findChromeBinary() {
  const candidates = [];
  if (process.env.CHROME_BIN) candidates.push(process.env.CHROME_BIN);
  candidates.push(
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  );
  const pathDirs = (process.env.PATH || "").split(":").filter(Boolean);
  for (const dir of pathDirs) {
    for (const bin of ["google-chrome", "chromium", "chromium-browser", "chrome"]) {
      candidates.push(join(dir, bin));
    }
  }
  const userHomes = new Set([homedir()]);
  const cwdMatch = process.cwd().match(/^(\/Users\/[^/]+)/);
  if (cwdMatch) userHomes.add(cwdMatch[1]);
  for (const home of userHomes) {
    const hfRoot = join(home, ".cache", "hyperframes", "chrome", "chrome-headless-shell");
    try {
      if (existsSync(hfRoot)) {
        for (const ver of readdirSync(hfRoot).sort().reverse()) {
          candidates.push(
            join(hfRoot, ver, "chrome-headless-shell-mac-arm64", "chrome-headless-shell"),
            join(hfRoot, ver, "chrome-headless-shell-mac-x64", "chrome-headless-shell"),
            join(hfRoot, ver, "chrome-headless-shell-linux64", "chrome-headless-shell"),
          );
        }
      }
    } catch {}
    const pwRoot = join(home, "Library", "Caches", "ms-playwright");
    try {
      if (existsSync(pwRoot)) {
        for (const ver of readdirSync(pwRoot).filter((d) => d.startsWith("chromium")).sort().reverse()) {
          candidates.push(
            join(pwRoot, ver, "chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"),
            join(pwRoot, ver, "chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"),
            join(pwRoot, ver, "chrome-headless-shell-mac-arm64", "chrome-headless-shell"),
          );
        }
      }
    } catch {}
  }
  for (const candidate of candidates) {
    if (isExecutableFile(candidate)) return candidate;
  }
  return null;
}

const MIME_BY_EXT = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".gif": "image/gif",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
});

function startStaticServer(rootDir) {
  const absRoot = resolve(rootDir);
  return new Promise((resolvePromise, rejectPromise) => {
    const server = createServer((req, res) => {
      try {
        const rawPath = (req.url || "/").split("?")[0].split("#")[0];
        const rel = rawPath === "/" ? "index.html" : rawPath.replace(/^\/+/, "");
        const full = resolve(absRoot, rel);
        if (!full.startsWith(absRoot) || !existsSync(full)) {
          res.writeHead(404);
          res.end("Not Found");
          return;
        }
        const mime = MIME_BY_EXT[extname(full).toLowerCase()] || "application/octet-stream";
        res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store" });
        res.end(readFileSync(full));
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });
    server.on("error", rejectPromise);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolvePromise({
        server,
        port: addr.port,
        baseUrl: `${HTTP_SCHEME}127.0.0.1:${addr.port}`,
      });
    });
  });
}

function spawnChromeOnce(chromeBin, profileDir, extraArgs = []) {
  return new Promise((resolvePromise, rejectPromise) => {
    const args = [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--remote-debugging-port=0",
      "--window-size=390,844",
      `--user-data-dir=${profileDir}`,
      ...extraArgs,
      "about:blank",
    ];
    const proc = spawn(chromeBin, args, { stdio: ["ignore", "pipe", "pipe"] });
    const wsRe = new RegExp(`DevTools listening on (${WS_SCHEME}[^\\s]+)`);
    let stderrBuf = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try { proc.kill("SIGKILL"); } catch {}
        rejectPromise(new Error(`Timed out waiting for Chrome DevTools WS URL. stderr:\n${stderrBuf}`));
      }
    }, 15000);

    const onChunk = (chunk) => {
      stderrBuf += chunk.toString("utf8");
      const m = stderrBuf.match(wsRe);
      if (m && !settled) {
        settled = true;
        clearTimeout(timer);
        resolvePromise({ proc, browserWsUrl: m[1] });
      }
    };
    proc.stderr.on("data", onChunk);
    proc.stdout.on("data", onChunk);
    proc.on("error", (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        rejectPromise(err);
      }
    });
    proc.on("exit", (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        rejectPromise(new Error(`Chrome exited early (${code}). stderr:\n${stderrBuf}`));
      }
    });
  });
}

async function launchChromeAndGetWsUrl(chromeBin, profileDir) {
  try {
    return await spawnChromeOnce(chromeBin, profileDir);
  } catch (err) {
    const msg = String(err?.message || err);
    if (msg.includes("MachPortRendezvousServer") || msg.includes("Permission denied (1100)")) {
      return await spawnChromeOnce(chromeBin, `${profileDir}-sp`, ["--single-process"]);
    }
    throw err;
  }
}

async function createCdpClient(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolveOpen, rejectOpen) => {
    const onOpen = () => {
      ws.removeEventListener("error", onErr);
      resolveOpen();
    };
    const onErr = (ev) => {
      ws.removeEventListener("open", onOpen);
      rejectOpen(new Error(`CDP WebSocket error: ${ev?.message || "connect failed"}`));
    };
    ws.addEventListener("open", onOpen, { once: true });
    ws.addEventListener("error", onErr, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();

  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id !== undefined) {
      const p = pending.get(msg.id);
      if (p) {
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        else p.resolve(msg.result);
      }
      return;
    }
    if (msg.method) {
      const list = listeners.get(msg.method);
      if (list) {
        for (const fn of list) fn(msg.params, msg.sessionId);
      }
    }
  });

  const send = (method, params = {}, sessionId = undefined) =>
    new Promise((resolveSend, rejectSend) => {
      const id = nextId++;
      const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
      pending.set(id, { resolve: resolveSend, reject: rejectSend });
      ws.send(JSON.stringify(payload));
    });

  const on = (method, fn) => {
    if (!listeners.has(method)) listeners.set(method, []);
    listeners.get(method).push(fn);
  };

  const close = () => {
    try { ws.close(); } catch {}
  };

  return { send, on, close };
}

function parseRgb(str) {
  const m = String(str || "").match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  return {
    r: Number(m[1]),
    g: Number(m[2]),
    b: Number(m[3]),
    a: m[4] === undefined ? 1 : Number(m[4]),
  };
}

function blendOver(fg, bg) {
  const a = fg.a ?? 1;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

function relLuminance({ r, g, b }) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(c1, c2) {
  const l1 = relLuminance(c1);
  const l2 = relLuminance(c2);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function writePassingFixtureWithGifs(inDir, commitSha) {
  const platforms = [
    "windows-x64",
    "macos-arm64",
    "linux-x64",
    "web-wasm",
    "ios-arm64",
    "android-arm64",
  ];
  for (const pid of platforms) {
    const platDir = join(inDir, pid);
    mkdirSync(platDir, { recursive: true });
    let showcaseGifs = [];
    if (pid === "linux-x64") {
      const classicDir = join(platDir, "showcase-gifs", "classic");
      const officialDir = join(classicDir, "official");
      mkdirSync(officialDir, { recursive: true });
      writeFileSync(join(classicDir, "Aurora_121092.gif"), encodeMinimalGif([79, 140, 255]));
      writeFileSync(join(officialDir, "Aurora_121092.gif"), encodeMinimalGif([79, 140, 255]));
      writeFileSync(join(classicDir, "Fire_121092.gif"), encodeMinimalGif([245, 158, 11]));
      writeFileSync(join(officialDir, "Fire_121092.gif"), encodeMinimalGif([245, 158, 11]));
      showcaseGifs = [
        {
          id: "classic/Aurora_121092",
          name: "Aurora_121092.pxc",
          canonicalName: "Aurora",
          title: "Aurora",
          packTag: "classic",
          gifRelPath: "showcase-gifs/classic/Aurora_121092.gif",
          officialRelPath: "showcase-gifs/classic/official/Aurora_121092.gif",
          officialKind: "gif",
          officialIsAnimated: false,
          officialFrames: 1,
          officialDurationSec: 0.1,
          width: 64,
          height: 64,
          framesTotal: 1,
          framesEvaluated: 1,
          framesExported: 1,
          framesUnique: 1,
          fps: 30,
          isAnimated: false,
          exact: true,
          rmse: 0,
          ssim: 1,
          matchRatio: 1,
          byteLength: 36,
        },
        {
          id: "classic/Fire_121092",
          name: "Fire_121092.pxc",
          canonicalName: "Fire",
          title: "Fire",
          packTag: "classic",
          gifRelPath: "showcase-gifs/classic/Fire_121092.gif",
          officialRelPath: "showcase-gifs/classic/official/Fire_121092.gif",
          officialKind: "gif",
          officialIsAnimated: false,
          officialFrames: 1,
          officialDurationSec: 0.1,
          width: 64,
          height: 64,
          framesTotal: 1,
          framesEvaluated: 1,
          framesExported: 1,
          framesUnique: 1,
          fps: 30,
          isAnimated: false,
          exact: true,
          rmse: 0,
          ssim: 1,
          matchRatio: 1,
          byteLength: 36,
        },
      ];
    }
    const report = {
      ok: true,
      commitSha,
      sdkVersion: "0.1.55",
      bytecodeAbi: "quickjs-bytecode-v1:5ab2246bcbd64b9d66e396043be05c2f77e7a6ab78e3125c56f8a1f62019a021",
      functional: {
        scenariosPassed: 20,
        scenariosTotal: 20,
        controlsVisited: 100,
        controlsTotal: 100,
        runtimeExceptions: 0,
        layoutOverflowCount: 0,
      },
      performance: {
        coldBootFirstFrameMs: { avg: 18, p50: 16 },
        routeSwitchMs: { avg: 6, p50: 5 },
        jsTurnUs: { p50: 4200, p95: 9000, p99: 12000 },
        playback: { fps: 60 },
      },
      functionalChecks: [
        {
          id: `${pid}:smoke`,
          name: `${pid} smoke check`,
          routeId: "workspace",
          viewportId: "desktop",
          status: "PASS",
          durationMs: 12,
        },
      ],
      screenshots: [],
      showcaseGifs,
      platformMeta: { bundleBytes: 12 * 1024 * 1024, durationSec: 30 },
    };
    writeFileSync(join(platDir, "acceptance-report.json"), JSON.stringify(report));
  }
}

function writePartialFailureFixtureZeroGifs(inDir, commitSha) {
  const winDir = join(inDir, "windows-x64");
  mkdirSync(winDir, { recursive: true });
  const winReport = {
    ok: false,
    commitSha,
    sdkVersion: "0.1.55",
    bytecodeAbi: "quickjs-bytecode-v1:5ab2246bcbd64b9d66e396043be05c2f77e7a6ab78e3125c56f8a1f62019a021",
    functional: {
      scenariosPassed: 18,
      scenariosTotal: 20,
      controlsVisited: 100,
      controlsTotal: 100,
      runtimeExceptions: 2,
      layoutOverflowCount: 0,
    },
    performance: {
      coldBootFirstFrameMs: { avg: 22, p50: 20 },
      routeSwitchMs: { avg: 8, p50: 7 },
      jsTurnUs: { p50: 4500, p95: 11000, p99: 14000 },
      playback: { fps: 60 },
    },
    functionalChecks: [
      {
        id: "win:runtime-exc",
        name: "Zero runtime exceptions",
        routeId: "workspace",
        viewportId: "desktop",
        status: "FAIL",
        durationMs: 15,
        violations: ["2 runtime exceptions detected"],
      },
    ],
    screenshots: [],
    showcaseGifs: [],
    platformMeta: { bundleBytes: 12 * 1024 * 1024, durationSec: 45 },
  };
  writeFileSync(join(winDir, "acceptance-report.json"), JSON.stringify(winReport));
}

async function runHeroPillAndFallbackCdpGate(outDir) {
  const chromeBin = findChromeBinary();
  assert.ok(chromeBin, "Headless Chrome/Chromium binary is required for W113-4 CDP verification.");

  const profileDir = mkdtempSync(join(tmpdir(), "w113-chrome-"));
  let server = null;
  let chromeProc = null;
  let cdp = null;

  try {
    const srv = await startStaticServer(outDir);
    server = srv.server;
    const launched = await launchChromeAndGetWsUrl(chromeBin, profileDir);
    chromeProc = launched.proc;
    cdp = await createCdpClient(launched.browserWsUrl);

    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });

    const consoleErrors = [];
    const uncaughtExceptions = [];
    cdp.on("Runtime.consoleAPICalled", (params, sid) => {
      if (sid === sessionId && params.type === "error") {
        consoleErrors.push((params.args || []).map((a) => a.value ?? a.description ?? "").join(" "));
      }
    });
    cdp.on("Runtime.exceptionThrown", (params, sid) => {
      if (sid === sessionId) {
        uncaughtExceptions.push(params.exceptionDetails?.text || "Uncaught exception");
      }
    });

    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Runtime.enable", {}, sessionId);

    const evalJs = async (expression) => {
      const res = await cdp.send(
        "Runtime.evaluate",
        { expression, returnByValue: true, awaitPromise: true },
        sessionId,
      );
      if (res.exceptionDetails) {
        throw new Error(`Page eval error: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ""}`);
      }
      return res.result?.value;
    };

    const waitFor = async (predicateExpr, timeoutMs = 8000, label = "condition") => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const val = await evalJs(predicateExpr);
        if (val) return val;
        await new Promise((r) => setTimeout(r, 40));
      }
      throw new Error(`Timed out waiting for ${label}`);
    };

    const matrix = [
      { scheme: "light", width: 360, height: 800, mobile: true },
      { scheme: "dark", width: 390, height: 844, mobile: true },
      { scheme: "light", width: 1280, height: 800, mobile: false },
      { scheme: "dark", width: 1920, height: 1080, mobile: false },
    ];
    const bannerBase = { r: 18, g: 24, b: 36, a: 1 };

    for (const cfg of matrix) {
      await cdp.send(
        "Emulation.setEmulatedMedia",
        { features: [{ name: "prefers-color-scheme", value: cfg.scheme }] },
        sessionId,
      );
      await cdp.send(
        "Emulation.setDeviceMetricsOverride",
        { width: cfg.width, height: cfg.height, deviceScaleFactor: cfg.mobile ? 2 : 1, mobile: cfg.mobile },
        sessionId,
      );
      await cdp.send("Page.navigate", { url: `${srv.baseUrl}/index.html#matrix` }, sessionId);
      await waitFor(
        `(() => Boolean(document.getElementById('runLink')?.textContent?.includes('53275572149')))()`,
        8000,
        `hydration ${cfg.scheme} ${cfg.width}x${cfg.height}`,
      );

      const heroAudit = await evalJs(`(() => {
        const banner = document.querySelector('.banner');
        const bannerRect = banner.getBoundingClientRect();
        const runLink = document.getElementById('runLink');
        const runStyle = getComputedStyle(runLink);
        const runRect = runLink.getBoundingClientRect();
        const sel = document.getElementById('historySelect');
        const selStyle = getComputedStyle(sel);
        const selRect = sel.getBoundingClientRect();
        const verdict = document.getElementById('verdictBadge');
        const navGifsCount = document.getElementById('navGifsCount');
        return {
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          bannerLeft: bannerRect.left,
          bannerRight: bannerRect.right,
          verdictText: verdict.textContent,
          verdictClass: verdict.className,
          navGifsCount: navGifsCount.textContent,
          runLink: {
            text: runLink.textContent,
            bg: runStyle.backgroundColor,
            color: runStyle.color,
            left: runRect.left,
            right: runRect.right,
            width: runRect.width,
          },
          historySelect: {
            bg: selStyle.backgroundColor,
            color: selStyle.color,
            appearance: selStyle.appearance || selStyle.webkitAppearance,
            left: selRect.left,
            right: selRect.right,
            width: selRect.width,
          },
        };
      })()`);

      const tag = `[${cfg.scheme} ${cfg.width}x${cfg.height}]`;
      assert.ok(heroAudit.scrollWidth <= heroAudit.innerWidth, `${tag} horizontal overflow ${heroAudit.scrollWidth} > ${heroAudit.innerWidth}`);
      assert.equal(heroAudit.verdictText, "ACCEPTANCE GATE FAILED", `${tag} verdict must remain ACCEPTANCE GATE FAILED`);
      assert.ok(heroAudit.verdictClass.includes("fail"), `${tag} verdict must carry fail class`);
      assert.ok(heroAudit.navGifsCount.includes("2 GIFs (fallback)"), `${tag} nav count must disclose fallback GIFs, got: ${heroAudit.navGifsCount}`);

      // Verify #runLink dark-glass styling & WCAG AA contrast (no white background!)
      const runBg = parseRgb(heroAudit.runLink.bg);
      const runFg = parseRgb(heroAudit.runLink.color);
      assert.ok(runBg && runFg, `${tag} failed to parse #runLink colors: bg=${heroAudit.runLink.bg}, color=${heroAudit.runLink.color}`);
      const runEffBg = blendOver(runBg, bannerBase);
      assert.ok(
        runEffBg.r < 90 && runEffBg.g < 90 && runEffBg.b < 110,
        `${tag} #runLink background must be dark glass (not white), got ${heroAudit.runLink.bg}`,
      );
      const runContrast = contrastRatio(runFg, runEffBg);
      assert.ok(runContrast >= 4.5, `${tag} #runLink WCAG AA contrast ratio too low: ${runContrast.toFixed(2)}`);
      assert.ok(
        heroAudit.runLink.right <= heroAudit.bannerRight + 0.5 && heroAudit.runLink.left >= heroAudit.bannerLeft - 0.5,
        `${tag} #runLink overflows banner`,
      );

      // Verify #historySelect dark-glass styling, appearance:none, & WCAG AA contrast (no iOS white pill!)
      const selBg = parseRgb(heroAudit.historySelect.bg);
      const selFg = parseRgb(heroAudit.historySelect.color);
      assert.ok(selBg && selFg, `${tag} failed to parse #historySelect colors: bg=${heroAudit.historySelect.bg}, color=${heroAudit.historySelect.color}`);
      assert.equal(heroAudit.historySelect.appearance, "none", `${tag} #historySelect must set appearance:none`);
      const selEffBg = blendOver(selBg, bannerBase);
      assert.ok(
        selEffBg.r < 90 && selEffBg.g < 90 && selEffBg.b < 110,
        `${tag} #historySelect background must be dark glass (not white), got ${heroAudit.historySelect.bg}`,
      );
      const selContrast = contrastRatio(selFg, selEffBg);
      assert.ok(selContrast >= 4.5, `${tag} #historySelect WCAG AA contrast ratio too low: ${selContrast.toFixed(2)}`);
      assert.ok(
        heroAudit.historySelect.right <= heroAudit.bannerRight + 0.5 && heroAudit.historySelect.left >= heroAudit.bannerLeft - 0.5,
        `${tag} #historySelect overflows banner`,
      );

      // Switch to Showcase GIFs view and verify fallback banner + rendered cards
      await evalJs(`document.querySelector('.nav-tab[data-view="showcase-gifs"]').click()`);
      await new Promise((r) => setTimeout(r, 80));
      const gifAudit = await evalJs(`(() => {
        const fb = document.getElementById('gifFallbackBanner');
        const cards = document.querySelectorAll('#gifGrid .gif-card');
        return {
          bannerVisible: fb && fb.classList.contains('visible'),
          bannerText: fb ? fb.textContent : '',
          cardCount: cards.length,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        };
      })()`);
      assert.equal(gifAudit.bannerVisible, true, `${tag} #gifFallbackBanner must be visible for carried-forward GIFs`);
      assert.ok(gifAudit.bannerText.includes("53228708857"), `${tag} #gifFallbackBanner must cite source Run #53228708857`);
      assert.equal(gifAudit.cardCount, 2, `${tag} carried-forward GIF wall must render 2 cards`);
      assert.ok(gifAudit.scrollWidth <= gifAudit.innerWidth, `${tag} #showcase-gifs overflow`);
    }

    assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join(" | ")}`);
    assert.equal(uncaughtExceptions.length, 0, `Uncaught exceptions: ${uncaughtExceptions.join(" | ")}`);
  } finally {
    if (cdp) cdp.close();
    if (chromeProc) {
      await new Promise((resolveExit) => {
        if (chromeProc.exitCode !== null || chromeProc.killed) {
          resolveExit();
          return;
        }
        const killTimer = setTimeout(() => {
          try { chromeProc.kill("SIGKILL"); } catch {}
          resolveExit();
        }, 1500);
        chromeProc.once("exit", () => {
          clearTimeout(killTimer);
          resolveExit();
        });
        try { chromeProc.kill("SIGTERM"); } catch { resolveExit(); }
      });
    }
    if (server) await new Promise((r) => server.close(() => r()));
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

async function runTest(name, fn) {
  await fn();
  console.log(`  ✓ ${name}`);
}

export async function runW113WorkbenchCiResilienceTests() {
  let passed = 0;
  const test = async (name, fn) => {
    await runTest(name, fn);
    passed++;
  };

  await test("W113-1: acceptance-dashboard.yml parses cleanly, uploads with always(), unblocks downstream probes, and keeps strict gate failure", () => {
    const wfPath = join(REPO_ROOT, ".github", "workflows", "acceptance-dashboard.yml");
    const parsedJson = execFileSync(
      "python3",
      ["-c", "import yaml, json, sys; print(json.dumps(yaml.safe_load(open(sys.argv[1], 'r', encoding='utf-8'))))", wfPath],
      { encoding: "utf8" },
    );
    const wf = JSON.parse(parsedJson);
    const jobs = wf.jobs || {};

    const win = jobs["probe-windows-x64"];
    assert.ok(win, "probe-windows-x64 job missing");
    assert.ok(win.outputs?.source_sha, "probe-windows-x64 must expose source_sha output");
    assert.ok(win.outputs?.guest_assets_ready, "probe-windows-x64 must expose guest_assets_ready output");
    assert.ok(win.outputs?.web_dist_ready, "probe-windows-x64 must expose web_dist_ready output");

    const stepByName = (job, name) => (job.steps || []).find((s) => s.name === name);
    for (const uploadName of [
      "Upload Guest Assets for Downstream Native & Web Jobs",
      "Upload Compiled Web Studio Bundle",
      "Upload Mobile Probe Baseline for Android Job",
      "Upload Sanitized Windows x64 Acceptance Bundle",
    ]) {
      const step = stepByName(win, uploadName);
      assert.ok(step, `Missing Windows upload step: ${uploadName}`);
      assert.ok(
        String(step.if || "").includes("always()"),
        `Step "${uploadName}" must include always() in if: condition, got: ${step.if}`,
      );
    }

    for (const [jobId, requiredSubstrings] of [
      ["probe-macos-ios-arm64", ["!cancelled()", "needs.probe-windows-x64.outputs.source_sha != ''", "guest_assets_ready == 'true'"]],
      ["probe-linux-conformance", ["!cancelled()", "needs.probe-windows-x64.outputs.source_sha != ''"]],
      ["probe-web-wasm", ["!cancelled()", "needs.probe-windows-x64.outputs.source_sha != ''", "web_dist_ready == 'true'"]],
      ["probe-android-arm64", ["!cancelled()", "needs.probe-windows-x64.outputs.source_sha != ''", "guest_assets_ready == 'true'"]],
    ]) {
      const job = jobs[jobId];
      assert.ok(job, `Downstream job missing: ${jobId}`);
      const cond = String(job.if || "");
      for (const sub of requiredSubstrings) {
        assert.ok(cond.includes(sub), `Job ${jobId} if: must include "${sub}", got: ${cond}`);
      }
    }

    const agg = jobs["aggregate-and-deploy-gh-pages"];
    assert.ok(agg, "aggregate-and-deploy-gh-pages job missing");
    assert.ok(String(agg.if || "").includes("!cancelled()"), "aggregate job must run when !cancelled()");
    const gateStep = stepByName(agg, "Enforce All Upstream Platform Gates Passed");
    assert.ok(gateStep, "Strict upstream gate enforcement step missing");
    const gateRun = String(gateStep.run || "");
    for (const neededJob of [
      "probe-windows-x64",
      "probe-macos-ios-arm64",
      "probe-linux-conformance",
      "probe-web-wasm",
      "probe-android-arm64",
    ]) {
      assert.ok(gateRun.includes(`needs.${neededJob}.result`), `Gate step must enforce ${neededJob}.result`);
    }
    assert.ok(gateRun.includes("exit 1"), "Gate step must exit 1 when any required upstream job fails");
  });

  await test("W113-2: Dashboard CSS/HTML/JS enforce dark-glass hero Run pills (no unstyled white pill) & fallback banner", () => {
    const css = buildDashboardCss();
    const html = buildDashboardHtml();
    const js = buildDashboardJs();

    assert.doesNotThrow(() => new Function(js), "Generated dashboard.js must parse cleanly");
    assert.ok(css.includes("color-scheme:dark"), "CSS must declare color-scheme:dark");
    assert.ok(css.includes("-webkit-appearance:none;appearance:none"), "CSS must reset native select appearance to prevent white iOS pills");
    assert.ok(css.includes("#historySelect{background-color:rgba(25,33,48,.92)"), "CSS must style #historySelect with dark glass background");
    assert.ok(css.includes("a.chip,a.chip:visited,#runLink,#runLink:visited{"), "CSS must explicitly style #runLink and a.chip in dark glass");
    assert.ok(css.includes(".fallback-banner{"), "CSS must include .fallback-banner styling");
    assert.ok(html.includes('id="gifFallbackBanner"'), "HTML must include #gifFallbackBanner");
    assert.ok(html.includes('id="runLink"'), "HTML must include #runLink");
    assert.ok(html.includes('id="historySelect"'), "HTML must include #historySelect");
    assert.ok(js.includes("renderGifFallbackBanner()"), "JS must invoke renderGifFallbackBanner()");
  });

  const workDir = mkdtempSync(join(tmpdir(), "w113-resilience-"));
  try {
    const run1In = join(workDir, "run1-in");
    const run1Out = join(workDir, "run1-out");
    const run2In = join(workDir, "run2-in");
    const run2Out = join(workDir, "run2-out");
    const run3Out = join(workDir, "run3-out");

    await test("W113-3: Showcase GIF carry-forward works on 0-GIF partial failure & consecutive failures while keeping ACCEPTANCE GATE FAILED", () => {
      // Run 1: healthy baseline with 2 showcase GIFs
      writePassingFixtureWithGifs(run1In, "c6041555a43089f96dd6376e6b4d5d7e30b19274");
      const r1 = buildAcceptanceDashboard({
        inputDir: run1In,
        outDir: run1Out,
        promoteLatest: true,
        runId: "53228708857",
        runUrl: "https://github.com/CodeEagle/bitdance-pocket-ci/actions/runs/53228708857",
        commitSha: "c6041555a43089f96dd6376e6b4d5d7e30b19274",
      });
      assert.equal(r1.data.overallStatus, "ALL PLATFORMS PASSED");
      assert.equal(r1.data.showcaseGifs.length, 2);
      assert.equal(r1.data.showcaseGifsFallback, null);

      // Run 2: partial failure (Windows runtimeExceptions=2, Linux missing -> 0 fresh GIFs)
      writePartialFailureFixtureZeroGifs(run2In, "5a3dc769b44db4106ef7fb218677dfa0c1d1c3e7");
      const r2 = buildAcceptanceDashboard({
        inputDir: run2In,
        outDir: run2Out,
        existingSiteDir: run1Out,
        existingHistoryDir: join(run1Out, "history"),
        promoteLatest: true,
        runId: "53275572149",
        runUrl: "https://github.com/CodeEagle/bitdance-pocket-ci/actions/runs/53275572149",
        commitSha: "5a3dc769b44db4106ef7fb218677dfa0c1d1c3e7",
      });

      // Strict failure verdict preserved
      assert.equal(r2.data.overallStatus, "ACCEPTANCE GATE FAILED");
      assert.equal(r2.data.overallOk, false);
      assert.equal(r2.data.summary.runtimeExceptions, 2);
      // Showcase GIFs carried forward with explicit fallback metadata
      assert.equal(r2.data.showcaseGifs.length, 2);
      assert.equal(r2.data.summary.showcaseGifsTotal, 2);
      assert.equal(r2.data.summary.showcaseGifsCarriedForward, true);
      assert.equal(r2.data.summary.showcaseGifsSourceRunId, "53228708857");
      assert.equal(r2.data.showcaseGifsFallback?.carriedForward, true);
      assert.equal(r2.data.showcaseGifsFallback?.sourceRunId, "53228708857");
      assert.equal(r2.data.showcaseGifsFallback?.sourceCommitShort, "c6041555a430");
      assert.ok(existsSync(join(run2Out, "showcase-gifs", "classic", "Aurora_121092.gif")));
      assert.ok(existsSync(join(run2Out, "showcase-gifs", "classic", "Fire_121092.gif")));
      const snap2Data = JSON.parse(readFileSync(join(run2Out, "history", "53275572149", "data", "latest.json"), "utf8"));
      assert.equal(snap2Data.showcaseGifs.length, 2);
      assert.ok(snap2Data.showcaseGifs[0].gifSrc.startsWith("../../showcase-gifs/"));
      assert.equal(snap2Data.showcaseGifsFallback?.carriedForward, true);

      // Run 3: simulate live gh-pages where prior root latest.json had 0 GIFs, recovering from history/53228708857
      const emptyRootPrior = join(workDir, "empty-root-prior");
      mkdirSync(join(emptyRootPrior, "data"), { recursive: true });
      const emptiedRootData = { ...r2.data, showcaseGifs: [], showcaseGifsFallback: null, summary: { ...r2.data.summary, showcaseGifsTotal: 0 } };
      writeFileSync(join(emptyRootPrior, "data", "latest.json"), JSON.stringify(emptiedRootData, null, 2));
      writeFileSync(join(emptyRootPrior, "index.html"), readFileSync(join(run2Out, "index.html"), "utf8"));
      // Copy showcase-gifs and history from run2Out into emptyRootPrior via helper call
      const resolvedFromHistory = resolvePriorShowcaseGifs({
        existingSiteDir: run2Out,
        effectiveHistoryDir: join(run2Out, "history"),
      });
      assert.ok(resolvedFromHistory && resolvedFromHistory.items.length === 2);
      assert.equal(resolvedFromHistory.fallback.sourceRunId, "53228708857");

      // Also verify direct recovery when root latest.json has [] but history has 53228708857
      const brokenRootDataPath = join(run2Out, "data", "latest.json");
      const savedRun2Json = readFileSync(brokenRootDataPath, "utf8");
      writeFileSync(brokenRootDataPath, JSON.stringify(emptiedRootData, null, 2));
      try {
        const r3 = buildAcceptanceDashboard({
          inputDir: run2In,
          outDir: run3Out,
          existingSiteDir: run2Out,
          existingHistoryDir: join(run2Out, "history"),
          promoteLatest: true,
          runId: "53279999999",
          runUrl: "https://github.com/CodeEagle/bitdance-pocket-ci/actions/runs/53279999999",
          commitSha: "5a3dc769b44db4106ef7fb218677dfa0c1d1c3e7",
        });
        assert.equal(r3.data.overallStatus, "ACCEPTANCE GATE FAILED");
        assert.equal(r3.data.showcaseGifs.length, 2);
        assert.equal(r3.data.showcaseGifsFallback?.carriedForward, true);
        assert.equal(r3.data.showcaseGifsFallback?.sourceRunId, "53228708857");
        assert.ok(r3.data.showcaseGifs[0].gifSrc.startsWith("showcase-gifs/"));
      } finally {
        writeFileSync(brokenRootDataPath, savedRun2Json, "utf8");
      }

      // Public whitelist CLI audit gate on run2Out & run3Out
      const scriptPath = join(REPO_ROOT, "scripts", "build_acceptance_dashboard.mjs");
      for (const dir of [run2Out, run3Out]) {
        const auditOut = execFileSync(process.execPath, [scriptPath, "--audit-dir", dir], { encoding: "utf8" });
        assert.ok(auditOut.includes("[whitelist-gate] PASSED"), `Unexpected audit output: ${auditOut}`);
      }
    });

    await test("W113-4: Headless Chrome CDP verifies dark-glass hero Run pills (WCAG AA across light/dark & 360-1920px) and fallback banner", async () => {
      await runHeroPillAndFallbackCdpGate(run2Out);
    });
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }

  console.log(`All ${passed} W113 workbench CI resilience tests passed.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runW113WorkbenchCiResilienceTests().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

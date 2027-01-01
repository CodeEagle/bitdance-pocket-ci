#!/usr/bin/env node
/**
 * W108D Mobile Viewport Overflow & Brand Logo Aspect-Ratio Regression Suite
 * (`tests/test_w108d_mobile_overflow.mjs`).
 *
 * Verifies:
 *  - formatBytecodeAbiDisplay() shortens prefix:<>=16 hex> to 10 hex chars + ellipsis
 *  - CSS safeguards on .logo, .brand > div, .chip, .banner, .banner-top, .meta-row, .wrap,
 *    and @media(max-width:640px) responsive rules
 *  - CLI build + --audit-dir public whitelist gate
 *  - Headless Chrome CDP live DOM checks at 375x812 and 390x844 across all 3 workbench views:
 *      * document.documentElement.scrollWidth <= window.innerWidth
 *      * every visible .chip inside .banner satisfies chip.right <= banner.right
 *      * .logo maintains 38x38 (1:1 aspect ratio) without squishing
 *      * #sdkChip displays short hash while preserving full SDK + ABI in title & data-full-abi
 *      * #historySelect and .nav-tab never overflow viewport
 *      * 0 console errors & 0 uncaught page exceptions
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
  formatBytecodeAbiDisplay,
} from "../scripts/build_acceptance_dashboard.mjs";

const HTTP_SCHEME = "http" + "://";
const WS_SCHEME = "ws" + "://";

const FULL_SHA256_ABI =
  "quickjs-bytecode-v1:5ab2246bcbd64b9d66e396043be05c2f77e7a6ab78e3125c56f8a1f62019a021";
const EXPECTED_SHORT_ABI = "quickjs-bytecode-v1:5ab2246bcb…";
const TEST_SDK_VERSION = "0.1.55";
const EXPECTED_FULL_SDK_LABEL = `SDK ${TEST_SDK_VERSION} · ${FULL_SHA256_ABI}`;
const EXPECTED_SHORT_SDK_LABEL = `SDK ${TEST_SDK_VERSION} · ${EXPECTED_SHORT_ABI}`;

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
    } catch {
      // Ignore sandboxed directory read errors
    }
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
    } catch {
      // Ignore sandboxed directory read errors
    }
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

function writeTestAcceptanceFixture(inDir) {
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
    const report = {
      ok: true,
      commitSha: "ba328e70123456789abcdef0123456789abcdef0",
      sdkVersion: TEST_SDK_VERSION,
      bytecodeAbi: FULL_SHA256_ABI,
      functional: {
        scenariosPassed: 6,
        scenariosTotal: 6,
        controlsVisited: 32,
        controlsTotal: 32,
        runtimeExceptions: 0,
        layoutOverflowCount: 0,
      },
      performance: {
        coldBootFirstFrameMs: { avg: 240, p50: 230 },
        routeSwitchMs: { avg: 12, p50: 11 },
        jsTurnUs: { p50: 4200, p95: 8900, p99: 11200 },
        playback: { fps: 60 },
      },
      functionalChecks: [
        {
          id: `${pid}_boot_clean`,
          name: "Cold boot & zero layout overflow",
          routeId: "workspace",
          viewportId: "mobile_portrait",
          status: "PASS",
          durationMs: 14,
        },
      ],
      screenshots: [],
      showcaseGifs: [],
      platformMeta: { bundleBytes: 18 * 1024 * 1024, durationSec: 42 },
    };
    writeFileSync(join(platDir, "acceptance-report.json"), JSON.stringify(report));
  }
}

async function runMobileViewportCdpGate() {
  const chromeBin = findChromeBinary();
  assert.ok(
    chromeBin,
    "Headless Chrome/Chromium binary is required for W108D-CDP mobile viewport gate.",
  );

  const workDir = mkdtempSync(join(tmpdir(), "w108d-mobile-cdp-"));
  const profileDir = join(workDir, "chrome-profile");
  mkdirSync(profileDir, { recursive: true });
  let server = null;
  let chromeProc = null;
  let cdp = null;

  try {
    const inDir = join(workDir, "in");
    const outDir = join(workDir, "out");
    writeTestAcceptanceFixture(inDir);

    buildAcceptanceDashboard({
      inputDir: inDir,
      outDir,
      runId: "24819204411",
      runUrl: "./index.html",
      commitSha: "ba328e70123456789abcdef0123456789abcdef0",
      releaseTag: "v1.23.5-mobile-acceptance-verify-long-tag",
    });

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
        consoleErrors.push(
          (params.args || []).map((a) => a.value ?? a.description ?? "").join(" "),
        );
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
        throw new Error(
          `Page eval error: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ""}`,
        );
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

    const viewports = [
      { name: "iPhone-375x812", width: 375, height: 812 },
      { name: "iPhone-390x844", width: 390, height: 844 },
    ];
    const views = ["matrix", "showcase-gifs", "performance"];

    for (const vp of viewports) {
      await cdp.send(
        "Emulation.setDeviceMetricsOverride",
        { width: vp.width, height: vp.height, deviceScaleFactor: 2, mobile: true },
        sessionId,
      );

      await cdp.send("Page.navigate", { url: `${srv.baseUrl}/index.html#matrix` }, sessionId);
      await waitFor(
        `(() => {
          const sdk = document.getElementById('sdkChip');
          return Boolean(sdk && sdk.textContent && sdk.textContent.includes('0.1.55'));
        })()`,
        8000,
        `dashboard hydrated at ${vp.name}`,
      );

      for (const view of views) {
        await evalJs(
          `document.querySelector('.nav-tab[data-view="${view}"]')?.click()`,
        );
        await new Promise((r) => setTimeout(r, 50));

        const audit = await evalJs(`(() => {
          const innerWidth = window.innerWidth;
          const scrollWidth = document.documentElement.scrollWidth;
          const banner = document.querySelector('.banner');
          const bannerRect = banner.getBoundingClientRect();
          const logo = document.querySelector('.logo');
          const logoRect = logo.getBoundingClientRect();
          const sdk = document.getElementById('sdkChip');
          const sel = document.getElementById('historySelect');
          const selRect = sel ? sel.getBoundingClientRect() : null;
          const chips = Array.from(banner.querySelectorAll('.chip'))
            .filter((el) => getComputedStyle(el).display !== 'none')
            .map((el) => {
              const r = el.getBoundingClientRect();
              return { id: el.id || el.textContent.slice(0, 20), left: r.left, right: r.right, width: r.width };
            });
          const navTabs = Array.from(document.querySelectorAll('.nav-tab')).map((el) => {
            const r = el.getBoundingClientRect();
            return { view: el.dataset.view, right: r.right, width: r.width };
          });
          return {
            innerWidth,
            scrollWidth,
            bannerLeft: bannerRect.left,
            bannerRight: bannerRect.right,
            logoW: logoRect.width,
            logoH: logoRect.height,
            sdkText: sdk.textContent,
            sdkTitle: sdk.getAttribute('title'),
            sdkFullAbi: sdk.getAttribute('data-full-abi'),
            selRight: selRect ? selRect.right : 0,
            chips,
            navTabs,
          };
        })()`);

        assert.ok(
          audit.scrollWidth <= audit.innerWidth,
          `[${vp.name} / #${view}] Horizontal page overflow: scrollWidth=${audit.scrollWidth} > innerWidth=${audit.innerWidth}`,
        );
        assert.ok(
          audit.logoW >= 37.5 && audit.logoH >= 37.5 && Math.abs(audit.logoW - audit.logoH) <= 0.5,
          `[${vp.name} / #${view}] .logo squished: ${audit.logoW.toFixed(2)}x${audit.logoH.toFixed(2)} (expected 38x38 1:1)`,
        );
        assert.equal(
          audit.sdkText,
          EXPECTED_SHORT_SDK_LABEL,
          `[${vp.name}] #sdkChip textContent mismatch`,
        );
        assert.equal(
          audit.sdkTitle,
          EXPECTED_FULL_SDK_LABEL,
          `[${vp.name}] #sdkChip title must preserve full untruncated ABI`,
        );
        assert.equal(
          audit.sdkFullAbi,
          EXPECTED_FULL_SDK_LABEL,
          `[${vp.name}] #sdkChip data-full-abi must preserve full untruncated ABI`,
        );
        for (const chip of audit.chips) {
          assert.ok(
            chip.right <= audit.bannerRight + 0.5,
            `[${vp.name} / #${view}] Chip "${chip.id}" overflows .banner right edge: chip.right=${chip.right.toFixed(2)} > banner.right=${audit.bannerRight.toFixed(2)}`,
          );
          assert.ok(
            chip.left >= audit.bannerLeft - 0.5,
            `[${vp.name} / #${view}] Chip "${chip.id}" overflows .banner left edge: chip.left=${chip.left.toFixed(2)} < banner.left=${audit.bannerLeft.toFixed(2)}`,
          );
        }
        assert.ok(
          audit.selRight <= audit.bannerRight + 0.5,
          `[${vp.name} / #${view}] #historySelect overflows .banner right edge: ${audit.selRight.toFixed(2)} > ${audit.bannerRight.toFixed(2)}`,
        );
        for (const tab of audit.navTabs) {
          assert.ok(
            tab.right <= audit.innerWidth + 0.5,
            `[${vp.name} / #${view}] .nav-tab[${tab.view}] overflows viewport: ${tab.right.toFixed(2)} > ${audit.innerWidth}`,
          );
        }
      }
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
    if (server) {
      await new Promise((r) => server.close(() => r()));
    }
    rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

async function runTest(name, fn) {
  await fn();
  console.log(`  ✓ ${name}`);
}

export async function runW108dMobileOverflowTests() {
  let passed = 0;
  const test = async (name, fn) => {
    await runTest(name, fn);
    passed++;
  };

  await test("W108D-1: formatBytecodeAbiDisplay shortens >=16-hex hashes and leaves short/non-hex ABIs intact", () => {
    assert.equal(formatBytecodeAbiDisplay(FULL_SHA256_ABI), EXPECTED_SHORT_ABI);
    assert.equal(formatBytecodeAbiDisplay("abi:0123456789abcdef"), "abi:0123456789…");
    assert.equal(formatBytecodeAbiDisplay("abi:ABCDEF0123456789aabb"), "abi:ABCDEF0123…");
    assert.equal(formatBytecodeAbiDisplay("abi:0123456789abcde"), "abi:0123456789abcde");
    assert.equal(formatBytecodeAbiDisplay("qjbc-v1"), "qjbc-v1");
    assert.equal(formatBytecodeAbiDisplay("quickjs-bytecode-v1:not-hex-value-123456"), "quickjs-bytecode-v1:not-hex-value-123456");
    assert.equal(formatBytecodeAbiDisplay(""), "");
    assert.equal(formatBytecodeAbiDisplay(null), "");
  });

  await test("W108D-2: Generated CSS/HTML/JS contain mobile overflow & 1:1 .logo rules and parse cleanly", () => {
    const css = buildDashboardCss();
    const html = buildDashboardHtml();
    const js = buildDashboardJs();

    assert.doesNotThrow(() => new Function(js), "Generated dashboard.js must parse cleanly");
    assert.ok(css.includes("flex-shrink:0"), "Missing flex-shrink:0 on .logo");
    assert.ok(css.includes("min-width:38px"), "Missing min-width:38px on .logo");
    assert.ok(css.includes("aspect-ratio:1 / 1"), "Missing aspect-ratio:1 / 1 on .logo");
    assert.ok(css.includes(".brand>div:not(.logo){min-width:0;flex:1}"), "Missing .brand>div:not(.logo) flex min-width safeguard");
    assert.ok(css.includes("overflow-wrap:anywhere"), "Missing overflow-wrap:anywhere on .chip");
    assert.ok(css.includes("word-break:break-word"), "Missing word-break:break-word on .chip");
    assert.ok(css.includes("white-space:normal"), "Missing white-space:normal on .chip");
    assert.ok(css.includes("@media(max-width:640px){.wrap{padding:12px 12px 48px}"), "Missing mobile 640px responsive overrides");
    assert.ok(html.includes('class="banner-actions"'), "HTML must use .banner-actions wrapper");
    assert.ok(js.includes("formatBytecodeAbiDisplay(d.bytecodeAbi)"), "renderBanner must format bytecodeAbi via formatBytecodeAbiDisplay");
    assert.ok(js.includes("sdkChip.title = sdkFull"), "renderBanner must preserve full ABI in title");
    assert.ok(js.includes("sdkChip.dataset.fullAbi = sdkFull"), "renderBanner must preserve full ABI in data-full-abi");
  });

  await test("W108D-3: CLI build + --audit-dir passes public whitelist gate with 64-char SHA-256 ABI", () => {
    const workDir = mkdtempSync(join(tmpdir(), "w108d-cli-"));
    try {
      const inDir = join(workDir, "in");
      const outDir = join(workDir, "out");
      writeTestAcceptanceFixture(inDir);
      const scriptPath = resolve(fileURLToPath(new URL("../scripts/build_acceptance_dashboard.mjs", import.meta.url)));

      execFileSync(
        process.execPath,
        [
          scriptPath,
          "--input-dir",
          inDir,
          "--out-dir",
          outDir,
          "--run-id",
          "w108d-cli",
          "--commit-sha",
          "ba328e70123456789abcdef0123456789abcdef0",
        ],
        { stdio: "pipe" },
      );

      const auditOut = execFileSync(
        process.execPath,
        [scriptPath, "--audit-dir", outDir],
        { encoding: "utf8" },
      );
      assert.ok(auditOut.includes("[whitelist-gate] PASSED"), `Unexpected audit output: ${auditOut}`);
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });

  await test("W108D-4: Headless Chrome CDP mobile viewport gate (375x812 & 390x844, zero overflow, 1:1 logo, short hash + full title/data-full-abi)", async () => {
    await runMobileViewportCdpGate();
  });

  console.log(`All ${passed} W108D mobile overflow tests passed.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runW108dMobileOverflowTests().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

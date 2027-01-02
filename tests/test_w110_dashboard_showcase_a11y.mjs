#!/usr/bin/env node
/**
 * W110 Dashboard `#showcase-gifs` Equal-Size, Sync Controls & Accessibility / Mobile UX Suite
 * (`tests/test_w110_dashboard_showcase_a11y.mjs`).
 *
 * Verifies:
 *  - W110-1: classifyShowcaseParity() distinguishes EXACT, Deterministic Parity, Stochastic Seed,
 *    Official Animated GIF, and Official Static Ref; computeLockstepFrameIndices() locksteps
 *    equal-frame GIFs even under 3cs (10%) centisecond truncation.
 *  - W110-2: Generated CSS/HTML/JS enforce :focus-visible outlines, sticky matrix first column,
 *    44x44px coarse-pointer/mobile touch targets, @media(hover:hover) gating,
 *    @media(prefers-reduced-motion:reduce), equal-size grid/compare columns, and wall transport bar.
 *  - W110-3: Headless Chrome CDP live DOM audit at Desktop (1280x800) & Mobile (390x844):
 *      * Strictly equal-size Official vs Ours display boxes (mismatched resolutions + non-square ratios)
 *      * Wall transport controls (Pause/Play, Prev/Next Frame Step, Scrubber, Sync Restart)
 *      * All 5 status badges visible & filterable
 *      * Keyboard accessibility (tabindex="0", role="button", Enter/Space opens Lightbox, Escape restores focus)
 *      * Mobile 44x44px touch targets (.pill, .btn, .vp-btn, .gif-sync-btn)
 *      * Mobile sticky first column on horizontal .matrix-wrap scroll
 *      * prefers-reduced-motion: reduce starts showcase wall calmly paused
 *      * 0 horizontal overflow & 0 console/page errors
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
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
import { pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";

import {
  buildAcceptanceDashboard,
  buildDashboardCss,
  buildDashboardHtml,
  buildDashboardJs,
  classifyShowcaseParity,
  computeLockstepFrameIndices,
} from "../scripts/build_acceptance_dashboard.mjs";

const HTTP_SCHEME = "http" + "://";
const WS_SCHEME = "ws" + "://";

function encodeTestGif({ width, height, gct, frames }) {
  const out = [];
  const pushU16 = (v) => out.push(v & 0xff, (v >> 8) & 0xff);
  const pushStr = (s) => {
    for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
  };

  pushStr("GIF89a");
  pushU16(width);
  pushU16(height);
  const gctCount = gct.length / 3;
  let sizePow = 0;
  while ((1 << (sizePow + 1)) < gctCount) sizePow++;
  out.push(0x80 | 0x70 | (sizePow & 7), 0, 0);
  for (let i = 0; i < (1 << (sizePow + 1)) * 3; i++) out.push(gct[i] ?? 0);

  out.push(0x21, 0xff, 0x0b);
  pushStr("NETSCAPE2.0");
  out.push(0x03, 0x01, 0x00, 0x00, 0x00);

  const lzwEncodeSimple = (indices, minCodeSize) => {
    const clearCode = 1 << minCodeSize;
    const eoiCode = clearCode + 1;
    const codeSize = minCodeSize + 1;
    const bytes = [];
    let bitBuf = 0;
    let bitCount = 0;
    const emit = (code) => {
      bitBuf |= code << bitCount;
      bitCount += codeSize;
      while (bitCount >= 8) {
        bytes.push(bitBuf & 0xff);
        bitBuf >>= 8;
        bitCount -= 8;
      }
    };
    const maxBeforeReset = (1 << codeSize) - eoiCode - 2;
    let sinceClear = 0;
    emit(clearCode);
    for (let i = 0; i < indices.length; i++) {
      emit(indices[i]);
      sinceClear++;
      if (sinceClear >= maxBeforeReset) {
        emit(clearCode);
        sinceClear = 0;
      }
    }
    emit(eoiCode);
    if (bitCount > 0) bytes.push(bitBuf & 0xff);
    return bytes;
  };

  for (const f of frames) {
    out.push(0x21, 0xf9, 0x04, ((f.disposal ?? 1) & 7) << 2);
    pushU16(f.delayCs ?? 10);
    out.push(0x00, 0x00);
    out.push(0x2c);
    pushU16(0);
    pushU16(0);
    pushU16(width);
    pushU16(height);
    out.push(0x00);
    const minCodeSize = Math.max(2, sizePow + 1);
    out.push(minCodeSize);
    const lzwBytes = lzwEncodeSimple(f.indices, minCodeSize);
    for (let off = 0; off < lzwBytes.length; off += 255) {
      const chunk = lzwBytes.slice(off, off + 255);
      out.push(chunk.length, ...chunk);
    }
    out.push(0x00);
  }
  out.push(0x3b);
  return new Uint8Array(out);
}

function encodeSolidPng(width, height, r, g, b, a = 255) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const t = Buffer.from(type, "ascii");
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([t, data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const rowLen = 1 + width * 4;
  const raw = Buffer.alloc(rowLen * height);
  for (let y = 0; y < height; y++) {
    const off = y * rowLen;
    raw[off] = 0;
    for (let x = 0; x < width; x++) {
      const p = off + 1 + x * 4;
      raw[p] = r;
      raw[p + 1] = g;
      raw[p + 2] = b;
      raw[p + 3] = a;
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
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
  for (const dir of (process.env.PATH || "").split(":").filter(Boolean)) {
    for (const bin of ["google-chrome", "chromium", "chromium-browser", "chrome"]) {
      candidates.push(join(dir, bin));
    }
  }
  const userHomes = new Set([homedir()]);
  const cwdMatch = process.cwd().match(/^(\/Users\/[^/]+)/);
  if (cwdMatch) userHomes.add(cwdMatch[1]);
  for (const home of userHomes) {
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
  for (const c of candidates) {
    if (isExecutableFile(c)) return c;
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
      resolvePromise({ server, baseUrl: `${HTTP_SCHEME}127.0.0.1:${addr.port}` });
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
      "--window-size=1280,800",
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
      if (!settled) { settled = true; clearTimeout(timer); rejectPromise(err); }
    });
    proc.on("exit", (code) => {
      if (!settled) { settled = true; clearTimeout(timer); rejectPromise(new Error(`Chrome exited (${code})`)); }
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
    const onOpen = () => { ws.removeEventListener("error", onErr); resolveOpen(); };
    const onErr = (ev) => { ws.removeEventListener("open", onOpen); rejectOpen(new Error(`CDP WS error: ${ev?.message}`)); };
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
    if (msg.method && listeners.has(msg.method)) {
      for (const fn of listeners.get(msg.method)) fn(msg.params, msg.sessionId);
    }
  });
  const send = (method, params = {}, sessionId = undefined) =>
    new Promise((resolveSend, rejectSend) => {
      const id = nextId++;
      pending.set(id, { resolve: resolveSend, reject: rejectSend });
      ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    });
  const on = (method, fn) => {
    if (!listeners.has(method)) listeners.set(method, []);
    listeners.get(method).push(fn);
  };
  const close = () => { try { ws.close(); } catch {} };
  return { send, on, close };
}

async function runW110CdpGate() {
  const chromeBin = findChromeBinary();
  assert.ok(chromeBin, "Headless Chrome/Chromium binary is required for W110-CDP gate.");

  const workDir = mkdtempSync(join(tmpdir(), "w110-dash-cdp-"));
  const profileDir = join(workDir, "chrome-profile");
  mkdirSync(profileDir, { recursive: true });
  let server = null;
  let chromeProc = null;
  let cdp = null;

  try {
    const inDir = join(workDir, "in");
    const outDir = join(workDir, "out");
    const gct = [255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 0];
    const make4Frames = (w, h, delayCs) =>
      [0, 1, 2, 3].map((ci) => ({ delayCs, disposal: 1, indices: new Uint8Array(w * h).fill(ci) }));

    // Build macos-arm64 & web-wasm with matrix shots + linux-x64 with 4 diverse showcase pairs
    for (const pid of ["windows-x64", "macos-arm64", "web-wasm", "ios-arm64", "android-arm64"]) {
      const pDir = join(inDir, pid);
      const sDir = join(pDir, "screenshots");
      mkdirSync(sDir, { recursive: true });
      const isMobile = pid === "ios-arm64" || pid === "android-arm64";
      const shotFile = isMobile ? "mobile_route_workspace.png" : "desktop_hd_route_workspace.png";
      writeFileSync(join(sDir, shotFile), encodeSolidPng(isMobile ? 90 : 160, isMobile ? 160 : 100, 34, 62, 110, 255));
      writeFileSync(
        join(pDir, "acceptance-report.json"),
        JSON.stringify({
          ok: true,
          commitSha: "w110a11y0000001",
          sdkVersion: "0.1.55",
          bytecodeAbi: "qjbc-v1",
          functional: { scenariosPassed: 6, scenariosTotal: 6, controlsVisited: 24, controlsTotal: 24, runtimeExceptions: 0, layoutOverflowCount: 0 },
          functionalChecks: [{ id: `${pid}_ok`, name: "Smoke", routeId: "workspace", viewportId: isMobile ? "mobile_portrait" : "desktop_hd", status: "PASS", durationMs: 8 }],
          screenshots: [
            {
              relativePath: `screenshots/${shotFile}`,
              fileName: shotFile,
              viewportId: isMobile ? "mobile_portrait" : "desktop_hd",
              routeId: "workspace",
              category: "matrix",
              stepId: "route_workspace",
              featureTag: "Studio Workspace",
              width: isMobile ? 390 : 1440,
              height: isMobile ? 844 : 900,
              byteLength: 2048,
              triggerMs: 12,
              ok: true,
            },
          ],
          showcaseGifs: [],
        }),
      );
    }

    const linuxDir = join(inDir, "linux-x64");
    const gifsDir = join(linuxDir, "showcase-gifs");
    mkdirSync(gifsDir, { recursive: true });

    // 1) EXACT + Official Animated GIF (64x64 vs 128x128)
    writeFileSync(join(gifsDir, "off_exact.gif"), encodeTestGif({ width: 64, height: 64, gct, frames: make4Frames(64, 64, 10) }));
    writeFileSync(join(gifsDir, "ours_exact.gif"), encodeTestGif({ width: 128, height: 128, gct, frames: make4Frames(128, 128, 10) }));
    // 2) Deterministic Parity + Official Animated GIF (128x64 wide, 3cs vs 3/4cs centisecond drift)
    writeFileSync(join(gifsDir, "off_det.gif"), encodeTestGif({ width: 128, height: 64, gct, frames: make4Frames(128, 64, 3) }));
    writeFileSync(join(gifsDir, "ours_det.gif"), encodeTestGif({ width: 128, height: 64, gct, frames: [
      { delayCs: 3, disposal: 1, indices: new Uint8Array(128 * 64).fill(0) },
      { delayCs: 4, disposal: 1, indices: new Uint8Array(128 * 64).fill(1) },
      { delayCs: 3, disposal: 1, indices: new Uint8Array(128 * 64).fill(2) },
      { delayCs: 3, disposal: 1, indices: new Uint8Array(128 * 64).fill(3) },
    ] }));
    // 3) Stochastic Seed + Official Static Ref (64x192 tall)
    writeFileSync(join(gifsDir, "off_stoch.png"), encodeSolidPng(64, 192, 180, 90, 220, 255));
    writeFileSync(join(gifsDir, "ours_stoch.gif"), encodeTestGif({ width: 64, height: 192, gct, frames: make4Frames(64, 192, 10) }));
    // 4) EXACT + Official Static Ref (56x56 vs 112x112 static)
    writeFileSync(join(gifsDir, "off_static.png"), encodeSolidPng(56, 56, 40, 160, 220, 255));
    writeFileSync(join(gifsDir, "ours_static.gif"), encodeTestGif({ width: 112, height: 112, gct, frames: [{ delayCs: 10, disposal: 1, indices: new Uint8Array(112 * 112).fill(2) }] }));

    writeFileSync(
      join(linuxDir, "acceptance-report.json"),
      JSON.stringify({
        ok: true,
        commitSha: "w110a11y0000001",
        sdkVersion: "0.1.55",
        bytecodeAbi: "qjbc-v1",
        functional: { scenariosPassed: 6, scenariosTotal: 6, controlsVisited: 24, controlsTotal: 24, runtimeExceptions: 0, layoutOverflowCount: 0 },
        functionalChecks: [{ id: "linux_ok", name: "Showcase parity", routeId: "workspace", viewportId: "desktop", status: "PASS", durationMs: 6 }],
        screenshots: [],
        showcaseGifs: [
          {
            id: "classic/ExactAnim",
            name: "ExactAnim_121092.pxc",
            canonicalName: "ExactAnim",
            packTag: "classic",
            gifRelPath: "ours_exact.gif",
            officialRelPath: "off_exact.gif",
            officialKind: "gif",
            officialIsAnimated: true,
            officialFrames: 4,
            officialDurationSec: 0.4,
            officialWidth: 64,
            officialHeight: 64,
            officialSource: "official-app",
            width: 64,
            height: 64,
            renderedWidth: 128,
            renderedHeight: 128,
            framesTotal: 4,
            framesEvaluated: 4,
            framesExported: 4,
            framesUnique: 4,
            fps: 10,
            rawFps: 10,
            isAnimated: true,
            hasRandom: false,
            exact: true,
            rmse: 0,
            ssim: 1,
            matchRatio: 1,
          },
          {
            id: "new50/DetWide",
            name: "DetWide_122003.pxc",
            canonicalName: "DetWide",
            packTag: "new50",
            gifRelPath: "ours_det.gif",
            officialRelPath: "off_det.gif",
            officialKind: "gif",
            officialIsAnimated: true,
            officialFrames: 4,
            officialDurationSec: 0.12,
            officialWidth: 128,
            officialHeight: 64,
            officialSource: "pxc-site",
            width: 128,
            height: 64,
            renderedWidth: 128,
            renderedHeight: 64,
            framesTotal: 4,
            framesEvaluated: 4,
            framesExported: 4,
            framesUnique: 4,
            fps: 30,
            rawFps: 30,
            isAnimated: true,
            hasRandom: false,
            exact: false,
            rmse: 0.45,
            ssim: 0.9998,
            matchRatio: 0.999,
          },
          {
            id: "classic/StochTall",
            name: "StochTall_121092.pxc",
            canonicalName: "StochTall",
            packTag: "classic",
            gifRelPath: "ours_stoch.gif",
            officialRelPath: "off_stoch.png",
            officialKind: "png",
            officialIsAnimated: false,
            officialFrames: 1,
            officialDurationSec: 0,
            officialWidth: 64,
            officialHeight: 192,
            officialSource: "ref-frame01",
            width: 64,
            height: 192,
            renderedWidth: 64,
            renderedHeight: 192,
            framesTotal: 4,
            framesEvaluated: 4,
            framesExported: 4,
            framesUnique: 4,
            fps: 10,
            rawFps: 10,
            isAnimated: true,
            hasRandom: true,
            exact: false,
            rmse: 14.2,
            ssim: 0.93,
            matchRatio: 0.94,
          },
          {
            id: "classic/ExactStatic",
            name: "ExactStatic_121092.pxc",
            canonicalName: "ExactStatic",
            packTag: "classic",
            gifRelPath: "ours_static.gif",
            officialRelPath: "off_static.png",
            officialKind: "png",
            officialIsAnimated: false,
            officialFrames: 1,
            officialDurationSec: 0,
            officialWidth: 56,
            officialHeight: 56,
            officialSource: "ref-frame01",
            width: 56,
            height: 56,
            renderedWidth: 112,
            renderedHeight: 112,
            framesTotal: 1,
            framesEvaluated: 1,
            framesExported: 1,
            framesUnique: 1,
            fps: 30,
            rawFps: 30,
            isAnimated: false,
            hasRandom: false,
            exact: true,
            rmse: 0,
            ssim: 1,
            matchRatio: 1,
          },
        ],
      }),
    );

    buildAcceptanceDashboard({ inputDir: inDir, outDir, runId: "w110-cdp", commitSha: "w110a11y0000001" });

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
      if (sid === sessionId) uncaughtExceptions.push(params.exceptionDetails?.text || "Uncaught exception");
    });

    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Runtime.enable", {}, sessionId);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }, sessionId);

    const evalJs = async (expression) => {
      const res = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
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

    // === DESKTOP 1280x800 AUDIT ===
    await cdp.send("Page.navigate", { url: `${srv.baseUrl}/index.html#showcase-gifs` }, sessionId);
    await waitFor(
      `(() => {
        const cards = document.querySelectorAll('#gifGrid .gif-card');
        if (cards.length !== 4) return false;
        const canvases = document.querySelectorAll('#gifGrid canvas.sync-canvas');
        return canvases.length === 8 && Array.from(canvases).every((c) => Number(c.dataset.frameCount || 0) >= 1);
      })()`,
      10000,
      "desktop 4 showcase cards painted",
    );

    const desktopAudit = await evalJs(`(() => {
      const cards = Array.from(document.querySelectorAll('#gifGrid .gif-card'));
      const badgeTexts = Array.from(document.querySelectorAll('#gifGrid .badge')).map((b) => b.textContent.trim());
      const pairs = cards.map((card) => {
        const title = card.querySelector('.gif-title')?.textContent?.trim();
        const off = card.querySelector('canvas[data-role="official"]').getBoundingClientRect();
        const ours = card.querySelector('canvas[data-role="ours"]').getBoundingClientRect();
        return {
          title,
          tabindex: card.getAttribute('tabindex'),
          role: card.getAttribute('role'),
          offW: off.width, offH: off.height,
          oursW: ours.width, oursH: ours.height,
        };
      });
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        badgeTexts,
        pairs,
      };
    })()`);

    assert.ok(desktopAudit.scrollWidth <= desktopAudit.innerWidth, `Desktop overflow: ${desktopAudit.scrollWidth} > ${desktopAudit.innerWidth}`);
    for (const expectedBadge of ["EXACT", "Deterministic Parity", "Stochastic Seed", "Official Animated GIF", "Official Static Ref"]) {
      assert.ok(desktopAudit.badgeTexts.includes(expectedBadge), `Missing status badge "${expectedBadge}" on #showcase-gifs`);
    }
    for (const p of desktopAudit.pairs) {
      assert.equal(p.tabindex, "0", `${p.title} .gif-card missing tabindex="0"`);
      assert.equal(p.role, "button", `${p.title} .gif-card missing role="button"`);
      assert.ok(
        Math.abs(p.offW - p.oursW) <= 1 && Math.abs(p.offH - p.oursH) <= 1,
        `Desktop equal-size mismatch on ${p.title}: off=${p.offW}x${p.offH} vs ours=${p.oursW}x${p.oursH}`,
      );
    }

    // Verify wall transport bar controls: Pause -> Sync Restart -> Next Frame -> Scrubber -> Sync Restart
    await evalJs(`document.getElementById('btnGifPlayPause').click()`);
    await evalJs(`document.getElementById('btnGifSyncAll').click()`);
    const wall0 = await evalJs(`(() => {
      const detCard = Array.from(document.querySelectorAll('#gifGrid .gif-card')).find((c) => c.querySelector('.gif-title').textContent.trim() === 'DetWide');
      return {
        paused: window.__BITDANCE_SYNC_PLAYER__.getState().gifPaused,
        readout: document.getElementById('gifWallFrameReadout').textContent.trim(),
        offIdx: Number(detCard.querySelector('canvas[data-role="official"]').dataset.frameIndex),
        oursIdx: Number(detCard.querySelector('canvas[data-role="ours"]').dataset.frameIndex),
      };
    })()`);
    assert.equal(wall0.paused, true);
    assert.equal(wall0.offIdx, 0);
    assert.equal(wall0.oursIdx, 0);
    assert.ok(wall0.readout.startsWith("Frame 1 / 4"), `Expected Frame 1 / 4 readout, got "${wall0.readout}"`);

    await evalJs(`document.getElementById('btnGifNextFrame').click()`);
    const wall1 = await evalJs(`(() => {
      const detCard = Array.from(document.querySelectorAll('#gifGrid .gif-card')).find((c) => c.querySelector('.gif-title').textContent.trim() === 'DetWide');
      return {
        readout: document.getElementById('gifWallFrameReadout').textContent.trim(),
        scrubberVal: document.getElementById('gifWallScrubber').value,
        offIdx: Number(detCard.querySelector('canvas[data-role="official"]').dataset.frameIndex),
        oursIdx: Number(detCard.querySelector('canvas[data-role="ours"]').dataset.frameIndex),
      };
    })()`);
    assert.equal(wall1.scrubberVal, "1");
    assert.equal(wall1.offIdx, wall1.oursIdx, "Wall Next Frame must keep DetWide official & ours in lockstep");
    assert.ok(wall1.readout.startsWith("Frame 2 / 4"), `Expected Frame 2 / 4 after Next Frame, got "${wall1.readout}"`);

    await evalJs(`(() => {
      const sc = document.getElementById('gifWallScrubber');
      sc.value = '3';
      sc.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    const wall3 = await evalJs(`(() => {
      const exactCard = Array.from(document.querySelectorAll('#gifGrid .gif-card')).find((c) => c.querySelector('.gif-title').textContent.trim() === 'ExactAnim');
      return {
        readout: document.getElementById('gifWallFrameReadout').textContent.trim(),
        offIdx: Number(exactCard.querySelector('canvas[data-role="official"]').dataset.frameIndex),
        oursIdx: Number(exactCard.querySelector('canvas[data-role="ours"]').dataset.frameIndex),
      };
    })()`);
    assert.equal(wall3.offIdx, 3);
    assert.equal(wall3.oursIdx, 3);
    assert.ok(wall3.readout.startsWith("Frame 4 / 4"), `Expected Frame 4 / 4 after scrubbing, got "${wall3.readout}"`);

    await evalJs(`document.getElementById('btnGifPrevFrame').click()`);
    const wall2 = await evalJs(`document.getElementById('gifWallFrameReadout').textContent.trim()`);
    assert.ok(wall2.startsWith("Frame 3 / 4"), `Expected Frame 3 / 4 after Prev Frame, got "${wall2}"`);

    // Keyboard Enter/Space on .gif-card opens Lightbox & Escape restores focus
    const kbGif = await evalJs(`(() => {
      const card = document.querySelector('#gifGrid .gif-card');
      card.focus();
      card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      const openedEnter = document.getElementById('lightboxModal').classList.contains('open');
      const hasRestartBtn = Boolean(document.getElementById('btnLbRestart'));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const closedEsc = !document.getElementById('lightboxModal').classList.contains('open');
      const focusRestored = document.activeElement === card;
      card.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
      const openedSpace = document.getElementById('lightboxModal').classList.contains('open');
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      card.blur();
      return { openedEnter, hasRestartBtn, closedEsc, focusRestored, openedSpace };
    })()`);
    assert.equal(kbGif.openedEnter, true, "Enter on .gif-card must open Lightbox");
    assert.equal(kbGif.hasRestartBtn, true, "Lightbox must include #btnLbRestart control");
    assert.equal(kbGif.closedEsc, true, "Escape must close Lightbox");
    assert.equal(kbGif.focusRestored, true, "Closing Lightbox must restore focus to triggering .gif-card");
    assert.equal(kbGif.openedSpace, true, "Space on .gif-card must open Lightbox");

    // Sticky transport bar, Reset Filters pill, 1-key shortcuts, typing guard & visibilitychange zero-CPU drain
    const uxPolish = await evalJs(`(() => {
      const bar = document.getElementById('gifTransportBar');
      const barStyle = getComputedStyle(bar);
      const prevBtnText = document.getElementById('btnGifPrevFrame').textContent.trim();
      const nextBtnText = document.getElementById('btnGifNextFrame').textContent.trim();
      const kbdHintsDesktopDisplay = getComputedStyle(document.querySelector('.kbd-hints')).display;

      // Filter via search ('/') and verify Escape clears & blurs, plus Reset Filters pill restores all
      document.body.focus();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }));
      const focusedSearch = document.activeElement === document.getElementById('gifSearch');
      const searchEl = document.getElementById('gifSearch');
      searchEl.value = 'ExactAnim';
      searchEl.dispatchEvent(new Event('input', { bubbles: true }));
      const filteredCount = document.querySelectorAll('#gifGrid .gif-card').length;
      const stickyCountFiltered = document.getElementById('gifStickyCount').textContent.trim();
      // Typing '1' inside search input must NOT switch tabs!
      searchEl.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true, cancelable: true }));
      const viewStillGifsWhileTyping = window.__BITDANCE_SYNC_PLAYER__.getState().activeView;
      // Escape clears search and blurs
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      const afterEscCount = document.querySelectorAll('#gifGrid .gif-card').length;
      const afterEscSearchVal = searchEl.value;

      // Click pill filter then click Reset Filters pill
      document.querySelector('#gifFilterPills .pill[data-gf="exact"]').click();
      const exactCount = document.querySelectorAll('#gifGrid .gif-card').length;
      const resetHasFilters = document.getElementById('btnGifResetFilters').classList.contains('has-filters');
      document.getElementById('btnGifResetFilters').click();
      const resetCount = document.querySelectorAll('#gifGrid .gif-card').length;

      // Space toggles play/pause, ArrowRight & ] auto-pause and step lockstep frame +1, ArrowLeft & [ step -1
      document.getElementById('btnGifSyncAll').click();
      if (window.__BITDANCE_SYNC_PLAYER__.getState().gifPaused) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
      }
      const playingAfterSpace = !window.__BITDANCE_SYNC_PLAYER__.getState().gifPaused;
      const rafWhilePlaying = window.__BITDANCE_SYNC_PLAYER__.getState().rafActive;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      const pausedAfterArrow = window.__BITDANCE_SYNC_PLAYER__.getState().gifPaused;
      const readoutAfterRight = document.getElementById('gifWallFrameReadout').textContent.trim();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ']', bubbles: true, cancelable: true }));
      const readoutAfterBracket = document.getElementById('gifWallFrameReadout').textContent.trim();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
      const readoutAfterLeft = document.getElementById('gifWallFrameReadout').textContent.trim();

      // Resume playback then simulate hidden tab visibilitychange -> rafActive must drop to false
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
      const rafBeforeHide = window.__BITDANCE_SYNC_PLAYER__.getState().rafActive;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      const rafWhileHidden = window.__BITDANCE_SYNC_PLAYER__.getState().rafActive;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
      const rafAfterVisible = window.__BITDANCE_SYNC_PLAYER__.getState().rafActive;

      // 1 / 2 / 3 primary tab switching with URL hash sync (#matrix, #showcase-gifs, #benchmarks)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true, cancelable: true }));
      const hash3 = window.location.hash;
      const view3 = window.__BITDANCE_SYNC_PLAYER__.getState().activeView;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true, cancelable: true }));
      const hash1 = window.location.hash;
      const view1 = window.__BITDANCE_SYNC_PLAYER__.getState().activeView;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true, cancelable: true }));
      const hash2 = window.location.hash;
      const view2 = window.__BITDANCE_SYNC_PLAYER__.getState().activeView;

      return {
        barPosition: barStyle.position,
        barTop: barStyle.top,
        barZIndex: barStyle.zIndex,
        prevBtnText,
        nextBtnText,
        kbdHintsDesktopDisplay,
        focusedSearch,
        filteredCount,
        stickyCountFiltered,
        viewStillGifsWhileTyping,
        afterEscCount,
        afterEscSearchVal,
        exactCount,
        resetHasFilters,
        resetCount,
        playingAfterSpace,
        rafWhilePlaying,
        pausedAfterArrow,
        readoutAfterRight,
        readoutAfterBracket,
        readoutAfterLeft,
        rafBeforeHide,
        rafWhileHidden,
        rafAfterVisible,
        hash3, view3, hash1, view1, hash2, view2,
      };
    })()`);
    assert.equal(uxPolish.barPosition, "sticky", ".gif-transport-bar must be position: sticky");
    assert.equal(uxPolish.barTop, "8px", ".gif-transport-bar must have top: 8px on desktop");
    assert.equal(uxPolish.barZIndex, "24", ".gif-transport-bar must have z-index: 24");
    assert.equal(uxPolish.prevBtnText, "◀ -1f", "Expected ◀ -1f step button");
    assert.equal(uxPolish.nextBtnText, "+1f ▶", "Expected +1f ▶ step button");
    assert.notEqual(uxPolish.kbdHintsDesktopDisplay, "none", ".kbd-hints should be visible on desktop");
    assert.equal(uxPolish.focusedSearch, true, "'/' shortcut must focus #gifSearch");
    assert.equal(uxPolish.filteredCount, 1, "Search 'ExactAnim' must filter to 1 card");
    assert.ok(uxPolish.stickyCountFiltered.startsWith("1 / 4"), `Expected sticky match count 1 / 4, got ${uxPolish.stickyCountFiltered}`);
    assert.equal(uxPolish.viewStillGifsWhileTyping, "showcase-gifs", "Typing '1' inside search input must be ignored by tab shortcut");
    assert.equal(uxPolish.afterEscCount, 4, "Escape must clear search and restore all 4 cards");
    assert.equal(uxPolish.afterEscSearchVal, "", "Escape must clear search value");
    assert.equal(uxPolish.exactCount, 2, "EXACT filter should match 2 cards");
    assert.equal(uxPolish.resetHasFilters, true, "Reset Filters pill should highlight when filters active");
    assert.equal(uxPolish.resetCount, 4, "Reset Filters pill must restore all 4 cards");
    assert.equal(uxPolish.playingAfterSpace, true, "Space must resume wall playback");
    assert.equal(uxPolish.rafWhilePlaying, true, "Master clock rAF should be active while playing");
    assert.equal(uxPolish.pausedAfterArrow, true, "ArrowRight must auto-pause wall playback");
    assert.ok(uxPolish.readoutAfterRight.startsWith("Frame 2 / 4"), `Expected Frame 2 / 4 after ArrowRight, got ${uxPolish.readoutAfterRight}`);
    assert.ok(uxPolish.readoutAfterBracket.startsWith("Frame 3 / 4"), `Expected Frame 3 / 4 after ']', got ${uxPolish.readoutAfterBracket}`);
    assert.ok(uxPolish.readoutAfterLeft.startsWith("Frame 2 / 4"), `Expected Frame 2 / 4 after ArrowLeft, got ${uxPolish.readoutAfterLeft}`);
    assert.equal(uxPolish.rafBeforeHide, true, "rAF must be running before tab hide");
    assert.equal(uxPolish.rafWhileHidden, false, "visibilitychange hidden must cancel rAF (0 CPU/battery drain)");
    assert.equal(uxPolish.rafAfterVisible, true, "visibilitychange visible must resume rAF cleanly");
    assert.equal(uxPolish.hash3, "#benchmarks", "Key '3' must sync URL hash to #benchmarks");
    assert.equal(uxPolish.view3, "performance", "Key '3' must switch to Benchmarks/Performance pane");
    assert.equal(uxPolish.hash1, "#matrix", "Key '1' must sync URL hash to #matrix");
    assert.equal(uxPolish.view1, "matrix", "Key '1' must switch to Matrix pane");
    assert.equal(uxPolish.hash2, "#showcase-gifs", "Key '2' must sync URL hash to #showcase-gifs");
    assert.equal(uxPolish.view2, "showcase-gifs", "Key '2' must switch to Showcase GIFs pane");

    // Keyboard Enter on .mcell in Matrix view
    await evalJs(`document.querySelector('.nav-tab[data-view="matrix"]').click()`);
    const kbMatrix = await evalJs(`(() => {
      const cell = document.querySelector('#matrixContainer .mcell');
      if (!cell) return { found: false };
      const tabindex = cell.getAttribute('tabindex');
      const role = cell.getAttribute('role');
      cell.focus();
      cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      const opened = document.getElementById('lightboxModal').classList.contains('open');
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return { found: true, tabindex, role, opened };
    })()`);
    assert.equal(kbMatrix.found, true, "Expected at least one .mcell in matrix");
    assert.equal(kbMatrix.tabindex, "0", ".mcell missing tabindex=\"0\"");
    assert.equal(kbMatrix.role, "button", ".mcell missing role=\"button\"");
    assert.equal(kbMatrix.opened, true, "Enter on .mcell must open Lightbox");

    // === MOBILE 390x844 AUDIT ===
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);

    // 1) Matrix sticky first column + 44px .vp-btn touch targets + zero page overflow
    const mobMatrix = await evalJs(`(() => {
      const wrap = document.querySelector('#matrixContainer');
      const th0 = wrap.querySelector('.matrix-table th:first-child');
      const td0 = wrap.querySelector('.matrix-table td:first-child');
      const wrapLeft = wrap.getBoundingClientRect().left;
      wrap.scrollLeft = 260;
      const thAfter = th0.getBoundingClientRect().left;
      const tdAfter = td0.getBoundingClientRect().left;
      const vpBtns = Array.from(document.querySelectorAll('#vpBar .vp-btn')).map((b) => {
        const r = b.getBoundingClientRect();
        return { text: b.textContent.trim(), w: r.width, h: r.height };
      });
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        wrapScrollLeft: wrap.scrollLeft,
        thPos: getComputedStyle(th0).position,
        tdPos: getComputedStyle(td0).position,
        wrapLeft,
        thAfter,
        tdAfter,
        vpBtns,
      };
    })()`);
    assert.ok(mobMatrix.scrollWidth <= mobMatrix.innerWidth, `Mobile #matrix overflow: ${mobMatrix.scrollWidth} > ${mobMatrix.innerWidth}`);
    assert.equal(mobMatrix.thPos, "sticky", "Matrix th:first-child must be position: sticky");
    assert.equal(mobMatrix.tdPos, "sticky", "Matrix td:first-child must be position: sticky");
    assert.ok(mobMatrix.wrapScrollLeft > 100, "Matrix wrapper should scroll horizontally on 390px mobile");
    assert.ok(Math.abs(mobMatrix.thAfter - mobMatrix.wrapLeft) <= 2, `Sticky th:first-child moved off left edge: ${mobMatrix.thAfter} vs ${mobMatrix.wrapLeft}`);
    assert.ok(Math.abs(mobMatrix.tdAfter - mobMatrix.wrapLeft) <= 2, `Sticky td:first-child moved off left edge: ${mobMatrix.tdAfter} vs ${mobMatrix.wrapLeft}`);
    for (const b of mobMatrix.vpBtns) {
      assert.ok(b.w >= 44 && b.h >= 44, `Mobile .vp-btn "${b.text}" < 44x44: ${b.w.toFixed(1)}x${b.h.toFixed(1)}`);
    }

    // 2) Mobile #showcase-gifs: zero overflow, equal-size panes, 44x44 touch targets (.pill, .btn, .gif-sync-btn)
    await evalJs(`document.querySelector('.nav-tab[data-view="showcase-gifs"]').click()`);
    await new Promise((r) => setTimeout(r, 120));
    const mobGifs = await evalJs(`(() => {
      const checkMin44 = (sel) => Array.from(document.querySelectorAll(sel))
        .filter((el) => getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0)
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { sel, text: (el.textContent || '').trim().slice(0, 24), w: r.width, h: r.height };
        });
      const pairs = Array.from(document.querySelectorAll('#gifGrid .gif-card')).map((card) => {
        const title = card.querySelector('.gif-title')?.textContent?.trim();
        const off = card.querySelector('canvas[data-role="official"]').getBoundingClientRect();
        const ours = card.querySelector('canvas[data-role="ours"]').getBoundingClientRect();
        return { title, offW: off.width, offH: off.height, oursW: ours.width, oursH: ours.height };
      });
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        kbdHintsDisplay: getComputedStyle(document.querySelector('.kbd-hints')).display,
        controls: [
          ...checkMin44('#view-showcase-gifs .pill'),
          ...checkMin44('#view-showcase-gifs .btn'),
          ...checkMin44('#view-showcase-gifs .gif-sync-btn'),
        ],
        pairs,
      };
    })()`);
    assert.ok(mobGifs.scrollWidth <= mobGifs.innerWidth, `Mobile #showcase-gifs overflow: ${mobGifs.scrollWidth} > ${mobGifs.innerWidth}`);
    assert.equal(mobGifs.kbdHintsDisplay, "none", ".kbd-hints must be hidden on narrow touch viewports");
    assert.ok(mobGifs.controls.length >= 10, "Expected mobile touch controls in #showcase-gifs");
    for (const c of mobGifs.controls) {
      assert.ok(c.w >= 43.9 && c.h >= 43.9, `Mobile touch target < 44x44 (${c.sel} "${c.text}"): ${c.w.toFixed(1)}x${c.h.toFixed(1)}`);
    }
    for (const p of mobGifs.pairs) {
      assert.ok(
        Math.abs(p.offW - p.oursW) <= 1 && Math.abs(p.offH - p.oursH) <= 1,
        `Mobile equal-size mismatch on ${p.title}: off=${p.offW}x${p.offH} vs ours=${p.oursW}x${p.oursH}`,
      );
    }

    // 3) Reduced motion preference starts showcase wall paused
    await cdp.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    }, sessionId);
    await cdp.send("Page.navigate", { url: `${srv.baseUrl}/index.html#showcase-gifs` }, sessionId);
    await waitFor(`document.querySelectorAll('#gifGrid .gif-card').length === 4`, 8000, "reduced motion reload");
    const rmPaused = await evalJs(`window.__BITDANCE_SYNC_PLAYER__.getState().gifPaused`);
    assert.equal(rmPaused, true, "prefers-reduced-motion: reduce must start showcase wall paused");

    assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join(" | ")}`);
    assert.equal(uncaughtExceptions.length, 0, `Uncaught exceptions: ${uncaughtExceptions.join(" | ")}`);
  } finally {
    if (cdp) cdp.close();
    if (chromeProc) {
      await new Promise((resolveExit) => {
        if (chromeProc.exitCode !== null || chromeProc.killed) { resolveExit(); return; }
        const killTimer = setTimeout(() => { try { chromeProc.kill("SIGKILL"); } catch {} resolveExit(); }, 1500);
        chromeProc.once("exit", () => { clearTimeout(killTimer); resolveExit(); });
        try { chromeProc.kill("SIGTERM"); } catch { resolveExit(); }
      });
    }
    if (server) await new Promise((r) => server.close(() => r()));
    rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

async function runTest(name, fn) {
  await fn();
  console.log(`  ✓ ${name}`);
}

export async function runW110DashboardShowcaseA11yTests() {
  let passed = 0;
  const test = async (name, fn) => {
    await runTest(name, fn);
    passed++;
  };

  await test("W110-1: classifyShowcaseParity distinguishes all 5 status badges & computeLockstepFrameIndices handles 3cs truncation", () => {
    const exactAnim = classifyShowcaseParity({ exact: true, hasRandom: false, officialIsAnimated: true });
    assert.equal(exactAnim.parityLabel, "EXACT");
    assert.equal(exactAnim.officialRefLabel, "Official Animated GIF");

    const detAnim = classifyShowcaseParity({ exact: false, hasRandom: false, officialIsAnimated: true });
    assert.equal(detAnim.parityLabel, "Deterministic Parity");
    assert.equal(detAnim.officialRefLabel, "Official Animated GIF");

    const stochStatic = classifyShowcaseParity({ exact: false, hasRandom: true, officialIsAnimated: false });
    assert.equal(stochStatic.parityLabel, "Stochastic Seed");
    assert.equal(stochStatic.officialRefLabel, "Official Static Ref");

    const exactRandom = classifyShowcaseParity({ exact: true, hasRandom: true, officialIsAnimated: true });
    assert.equal(exactRandom.parityLabel, "EXACT");

    // 60 frames @ 30ms (1800ms official 3cs truncation) vs 60 frames @ 33.3ms (2000ms ours exact)
    const makeSeq = (count, totalMs) => {
      const frames = [];
      let cursor = 0;
      for (let i = 0; i < count; i++) {
        const end = Math.round(((i + 1) * totalMs) / count);
        frames.push({ startMs: cursor, endMs: end, delayMs: end - cursor });
        cursor = end;
      }
      return { frames, totalDurationMs: totalMs, isAnimated: true };
    };
    const off60 = makeSeq(60, 1800);
    const ours60 = makeSeq(60, 2000);
    for (const ms of [0, 33, 250, 999, 1500, 1990]) {
      const lock = computeLockstepFrameIndices(off60, ours60, ms);
      assert.equal(lock.officialIdx, lock.oursIdx, `3cs truncation drift at ${ms}ms`);
    }
  });

  await test("W110-2: Generated CSS/HTML/JS enforce :focus-visible, sticky matrix col, 44px touch targets, hover/reduced-motion media queries & wall transport", () => {
    const css = buildDashboardCss();
    const html = buildDashboardHtml();
    const js = buildDashboardJs();

    assert.doesNotThrow(() => new Function(js), "Generated dashboard.js must parse cleanly");

    // :focus-visible on required interactive selectors
    for (const sel of [".nav-tab:focus-visible", ".vp-btn:focus-visible", ".pill:focus-visible", ".btn:focus-visible", "select:focus-visible", "input[type=search]:focus-visible", ".mcell:focus-visible", ".gif-card:focus-visible"]) {
      assert.ok(css.includes(sel), `Missing :focus-visible rule for ${sel}`);
    }
    assert.ok(css.includes("outline:2px solid var(--accent)"), "Missing 2px solid var(--accent) focus-visible outline");

    // Sticky first column in matrix table
    assert.ok(
      css.includes(".matrix-table th:first-child,.matrix-table td:first-child{position:sticky;left:0;background:var(--surface);z-index:2"),
      "Missing sticky first column rule on .matrix-table",
    );

    // 44px touch targets (mobile + tablet <= 820px + safe-area-inset)
    assert.ok(css.includes("@media(pointer:coarse),(max-width:640px)"), "Missing coarse-pointer / mobile touch target media query");
    assert.ok(css.includes("@media(pointer:coarse),(max-width:820px)"), "Missing coarse-pointer / tablet 820px touch target media query");
    assert.ok(css.includes(".pill,.btn,.vp-btn,.gif-sync-btn{min-height:44px;min-width:44px"), "Missing 44x44px min-height/min-width rule");
    assert.ok(css.includes("env(safe-area-inset-"), "Missing env(safe-area-inset-*) safe-area padding");
    assert.ok(css.includes("position:sticky;top:8px;z-index:24"), "Missing sticky .gif-transport-bar rule");
    assert.ok(css.includes("backdrop-filter:blur(12px)"), "Missing backdrop-filter:blur(12px) on sticky .gif-transport-bar");
    assert.ok(js.includes('document.addEventListener("visibilitychange"'), "Missing visibilitychange hidden-tab pause listener");

    // Hover transforms gated behind @media(hover:hover)
    const hoverMediaIdx = css.indexOf("@media(hover:hover){");
    assert.ok(hoverMediaIdx > 0, "Missing @media(hover:hover) media query");
    const beforeHoverMedia = css.slice(0, hoverMediaIdx);
    assert.ok(!beforeHoverMedia.includes(":hover{"), "Ungated :hover rules found outside @media(hover:hover)");
    assert.ok(css.includes("@media(prefers-reduced-motion:reduce)"), "Missing @media(prefers-reduced-motion:reduce)");

    // Strict equal-size columns
    assert.ok(css.includes(".gif-stage-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))"), "Missing equal-width repeat(2,minmax(0,1fr)) on .gif-stage-pair");
    assert.ok(css.includes(".compare-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))"), "Missing equal-width repeat(2,minmax(0,1fr)) on .compare-grid");

    // Wall transport bar controls
    for (const id of ["gifTransportBar", "btnGifPlayPause", "btnGifPrevFrame", "btnGifNextFrame", "btnGifSyncAll", "gifWallScrubber", "gifWallFrameReadout", "gifStickyCount", "btnGifResetFilters"]) {
      assert.ok(html.includes(`id="${id}"`), `Missing #${id} in dashboard HTML`);
    }
    assert.ok(js.includes('id="btnLbRestart"'), "Missing #btnLbRestart in Lightbox player bar");
    assert.ok(js.includes('tabindex="0" role="button"'), "Missing keyboard role/tabindex on clickable tiles");
  });

  await test("W110-3: Headless Chrome CDP Desktop (1280x800) & Mobile (390x844) showcase sync, badges, sticky matrix, 44px touch targets & keyboard a11y", async () => {
    await runW110CdpGate();
  });

  console.log(`All ${passed} W110 dashboard showcase & accessibility tests passed.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runW110DashboardShowcaseA11yTests().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

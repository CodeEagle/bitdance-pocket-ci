#!/usr/bin/env node
/**
 * W112 Acceptance Workbench 1-Click Compare Modes & Instant Sort Regression Suite
 * (`tests/test_w112_workbench_compare_modes.mjs`).
 *
 * Verifies:
 *  - W112-1: Pure pixel compositing (`composeOverlayRgba`, `computeDiffHighlightRgba`) and
 *    deterministic sort modes (`sortShowcaseGifs`: default, rmse_desc, exact_first, animated_first).
 *  - W112-2: Generated CSS/HTML/JS syntax, segmented compare controls, opacity slider,
 *    sort selector, >=44px touch CSS, focus-visible, hover-gating, reduced-motion,
 *    and `--audit-dir` public-repo whitelist gate (zero private paths/secrets/tokens).
 *  - W112-3: Headless Chrome CDP live DOM & pixel verification across 360x800, 390x844,
 *    820x1180, 1280x800, and 1920x1080:
 *      * Side-by-Side default (0 compositeDraws, 2-pane layout preserved)
 *      * Overlay 50% (叠图) + 0%..100% opacity slider live pixel blending & frame stepping
 *      * Diff Highlight amplified |Official - Ours| heatmap (exact vs subtle 4-LSB vs full drift)
 *      * Sort-by-RMSE / Exact 0px First / Animated First / Default + Reset Filters integration
 *      * 1-key shortcuts O / D / V / S + strict typing-in-<input> guard
 *      * IntersectionObserver off-screen skip + visibilitychange hidden-tab 0-drain guard
 *      * Multi-terminal >=44px touch targets, 0 horizontal overflow, prefers-reduced-motion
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
import { deflateSync } from "node:zlib";

import {
  buildAcceptanceDashboard,
  buildDashboardCss,
  buildDashboardHtml,
  buildDashboardJs,
  composeOverlayRgba,
  computeDiffHighlightRgba,
  sortShowcaseGifs,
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

function buildW112Fixture(inDir) {
  const linuxDir = join(inDir, "linux-x64");
  const gifsDir = join(linuxDir, "showcase-gifs");
  mkdirSync(gifsDir, { recursive: true });

  // Palette: 0=red, 1=green, 2=blue, 3=yellow
  const gct = [255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 0];
  const makeFrames = (w, h, colorSeq) =>
    colorSeq.map((ci) => ({ delayCs: 10, disposal: 1, indices: new Uint8Array(w * h).fill(ci) }));

  // 1) SubtleStatic: Official PNG (100,100,100) vs Ours GIF (104,100,100) -> 4-LSB drift
  writeFileSync(join(gifsDir, "off_subtle.png"), encodeSolidPng(32, 32, 100, 100, 100, 255));
  writeFileSync(
    join(gifsDir, "ours_subtle.gif"),
    encodeTestGif({
      width: 32,
      height: 32,
      gct: [104, 100, 100, 0, 0, 0],
      frames: [{ delayCs: 10, disposal: 1, indices: new Uint8Array(32 * 32).fill(0) }],
    }),
  );

  // 2) ExactAnim: 4 frames identical [0,1,2,3] on both Official (64x64) and Ours (64x64)
  const exactGif = encodeTestGif({ width: 64, height: 64, gct, frames: makeFrames(64, 64, [0, 1, 2, 3]) });
  writeFileSync(join(gifsDir, "off_exact_anim.gif"), exactGif);
  writeFileSync(join(gifsDir, "ours_exact_anim.gif"), exactGif);

  // 3) MismatchAnim: 4 frames, Official 64x64 [red, green, blue, yellow] vs Ours 128x128 [blue, yellow, red, green]
  writeFileSync(join(gifsDir, "off_mismatch.gif"), encodeTestGif({ width: 64, height: 64, gct, frames: makeFrames(64, 64, [0, 1, 2, 3]) }));
  writeFileSync(join(gifsDir, "ours_mismatch.gif"), encodeTestGif({ width: 128, height: 128, gct, frames: makeFrames(128, 128, [2, 3, 0, 1]) }));

  // 4) ExactStatic: 1 frame identical [0, 255, 0]
  writeFileSync(join(gifsDir, "off_exact_static.png"), encodeSolidPng(32, 32, 0, 255, 0, 255));
  writeFileSync(join(gifsDir, "ours_exact_static.gif"), encodeTestGif({ width: 32, height: 32, gct, frames: makeFrames(32, 32, [1]) }));

  const showcaseGifs = [
    {
      id: "classic/SubtleStatic",
      name: "SubtleStatic_121092.pxc",
      canonicalName: "SubtleStatic",
      packTag: "classic",
      gifRelPath: "ours_subtle.gif",
      officialRelPath: "off_subtle.png",
      officialKind: "png",
      officialIsAnimated: false,
      officialFrames: 1,
      officialDurationSec: 0,
      officialWidth: 32,
      officialHeight: 32,
      officialSource: "ref-frame01",
      width: 32,
      height: 32,
      renderedWidth: 32,
      renderedHeight: 32,
      framesTotal: 1,
      framesEvaluated: 1,
      framesExported: 1,
      framesUnique: 1,
      fps: 30,
      rawFps: 30,
      isAnimated: false,
      hasRandom: false,
      exact: false,
      rmse: 2.3,
      ssim: 0.998,
      matchRatio: 0.99,
    },
    {
      id: "classic/ExactAnim",
      name: "ExactAnim_121092.pxc",
      canonicalName: "ExactAnim",
      packTag: "classic",
      gifRelPath: "ours_exact_anim.gif",
      officialRelPath: "off_exact_anim.gif",
      officialKind: "gif",
      officialIsAnimated: true,
      officialFrames: 4,
      officialDurationSec: 0.4,
      officialWidth: 64,
      officialHeight: 64,
      officialSource: "official-app",
      width: 64,
      height: 64,
      renderedWidth: 64,
      renderedHeight: 64,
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
      id: "new50/MismatchAnim",
      name: "MismatchAnim_122003.pxc",
      canonicalName: "MismatchAnim",
      packTag: "new50",
      gifRelPath: "ours_mismatch.gif",
      officialRelPath: "off_mismatch.gif",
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
      framesTotal: 8,
      framesEvaluated: 8,
      framesExported: 4,
      framesUnique: 4,
      fps: 10,
      rawFps: 10,
      isAnimated: true,
      hasRandom: false,
      exact: false,
      rmse: 42.5,
      ssim: 0.45,
      matchRatio: 0.0,
    },
    {
      id: "classic/ExactStatic",
      name: "ExactStatic_121092.pxc",
      canonicalName: "ExactStatic",
      packTag: "classic",
      gifRelPath: "ours_exact_static.gif",
      officialRelPath: "off_exact_static.png",
      officialKind: "png",
      officialIsAnimated: false,
      officialFrames: 1,
      officialDurationSec: 0,
      officialWidth: 32,
      officialHeight: 32,
      officialSource: "ref-frame01",
      width: 32,
      height: 32,
      renderedWidth: 32,
      renderedHeight: 32,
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
  ];

  // Add 16 filler static cards so bottom cards sit far below the fold (IntersectionObserver gate)
  for (let i = 1; i <= 16; i++) {
    const num = String(i).padStart(2, "0");
    showcaseGifs.push({
      id: `classic/Filler_${num}`,
      name: `Filler_${num}_121092.pxc`,
      canonicalName: `Filler_${num}`,
      packTag: "classic",
      gifRelPath: "ours_exact_static.gif",
      officialRelPath: "off_exact_static.png",
      officialKind: "png",
      officialIsAnimated: false,
      officialFrames: 1,
      officialDurationSec: 0,
      officialWidth: 32,
      officialHeight: 32,
      officialSource: "ref-frame01",
      width: 32,
      height: 32,
      renderedWidth: 32,
      renderedHeight: 32,
      framesTotal: 1,
      framesEvaluated: 1,
      framesExported: 1,
      framesUnique: 1,
      fps: 30,
      rawFps: 30,
      isAnimated: false,
      hasRandom: false,
      exact: false,
      rmse: 1.0,
      ssim: 0.999,
      matchRatio: 0.99,
    });
  }

  writeFileSync(
    join(linuxDir, "acceptance-report.json"),
    JSON.stringify({
      ok: true,
      commitSha: "w112compare00001",
      sdkVersion: "0.1.55",
      bytecodeAbi: "qjbc-v1",
      functional: {
        scenariosPassed: 6,
        scenariosTotal: 6,
        controlsVisited: 24,
        controlsTotal: 24,
        runtimeExceptions: 0,
        layoutOverflowCount: 0,
      },
      functionalChecks: [
        { id: "linux_compare_modes", name: "Compare Modes Gate", routeId: "workspace", viewportId: "desktop", status: "PASS", durationMs: 5 },
      ],
      screenshots: [],
      showcaseGifs,
    }),
  );
}

async function runW112CdpGate() {
  const chromeBin = findChromeBinary();
  assert.ok(chromeBin, "Headless Chrome/Chromium binary is required for W112-CDP gate.");

  const workDir = mkdtempSync(join(tmpdir(), "w112-compare-cdp-"));
  const profileDir = join(workDir, "chrome-profile");
  mkdirSync(profileDir, { recursive: true });
  let server = null;
  let chromeProc = null;
  let cdp = null;

  try {
    const inDir = join(workDir, "in");
    const outDir = join(workDir, "out");
    buildW112Fixture(inDir);

    const built = buildAcceptanceDashboard({
      inputDir: inDir,
      outDir,
      runId: "w112-cdp",
      commitSha: "w112compare00001",
    });
    assert.equal(built.whitelistAudit.ok, true);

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

    await cdp.send("Page.navigate", { url: `${srv.baseUrl}/index.html#showcase-gifs` }, sessionId);
    await waitFor(
      `(() => {
        const cards = document.querySelectorAll('#gifGrid .gif-card');
        if (cards.length !== 20) return false;
        const firstTwoCanvases = cards[0].querySelectorAll('canvas.sync-canvas');
        return firstTwoCanvases.length === 2 && Array.from(firstTwoCanvases).every((c) => Number(c.dataset.frameCount || 0) >= 1);
      })()`,
      10000,
      "initial 20 showcase cards hydrated in side-by-side",
    );

    // Pause and sync to frame 0 so pixel sampling is 100% deterministic
    await evalJs(`(() => {
      if (!window.__BITDANCE_SYNC_PLAYER__.getState().gifPaused) {
        document.getElementById('btnGifPlayPause').click();
      }
      document.getElementById('btnGifSyncAll').click();
    })()`);

    // 1) Side-by-Side default invariants: 0 composite draws, slider hidden, 2-pane layout
    const sbsState = await evalJs(`(() => {
      const st = window.__BITDANCE_SYNC_PLAYER__.getState();
      const opWrap = document.getElementById('gifOverlayOpacityWrap');
      const titles = Array.from(document.querySelectorAll('#gifGrid .gif-card .gif-title')).slice(0, 4).map((el) => el.textContent.trim());
      return {
        compareMode: st.compareMode,
        compositeDraws: st.compositeDraws,
        gifSort: st.gifSort,
        sliderDisplay: getComputedStyle(opWrap).display,
        pairCount: document.querySelectorAll('#gifGrid .gif-stage-pair').length,
        titles,
      };
    })()`);
    assert.equal(sbsState.compareMode, "side-by-side");
    assert.equal(sbsState.compositeDraws, 0, "Side-by-Side must incur 0 composite canvas draws");
    assert.equal(sbsState.gifSort, "default");
    assert.equal(sbsState.sliderDisplay, "none", "Overlay opacity slider must stay hidden in Side-by-Side");
    assert.equal(sbsState.pairCount, 20);
    assert.deepEqual(sbsState.titles, ["SubtleStatic", "ExactAnim", "MismatchAnim", "ExactStatic"]);

    // 2) Switch to Overlay 50% (叠图) via pill click and verify pixel blend + 0%..100% slider + frame step
    await evalJs(`document.querySelector('#gifCompareModeGroup .seg-btn[data-compare-mode="overlay"]').click()`);
    await waitFor(
      `(() => {
        const card = Array.from(document.querySelectorAll('#gifGrid .gif-card')).find((c) => c.querySelector('.gif-title').textContent.trim() === 'MismatchAnim');
        const c = card && card.querySelector('canvas.composite-canvas');
        return Boolean(c && c.dataset.compositeRendered === '1');
      })()`,
      8000,
      "MismatchAnim overlay composite rendered",
    );

    const sampleCard = (title) =>
      evalJs(`(() => {
        const card = Array.from(document.querySelectorAll('#gifGrid .gif-card')).find((c) => c.querySelector('.gif-title').textContent.trim() === ${JSON.stringify(title)});
        const c = card.querySelector('canvas.composite-canvas');
        const ctx = c.getContext('2d');
        const d = ctx.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
        const cs = getComputedStyle(c);
        return {
          w: c.width,
          h: c.height,
          rgba: [d[0], d[1], d[2], d[3]],
          imageRendering: cs.imageRendering,
          label: card.querySelector('.gif-pane-label').textContent.trim(),
          rendered: c.dataset.compositeRendered,
        };
      })()`);

    const ov50 = await sampleCard("MismatchAnim");
    assert.equal(ov50.w, 128, "Overlay canvas must upscale to max resolution (128)");
    assert.equal(ov50.h, 128);
    assert.deepEqual(ov50.rgba, [128, 0, 128, 255], "50% overlay of Red [255,0,0] + Blue [0,0,255] must be [128,0,128,255]");
    assert.ok(ov50.imageRendering.includes("pixelated") || ov50.imageRendering.includes("crisp"), `Expected pixelated rendering, got ${ov50.imageRendering}`);
    assert.ok(ov50.label.includes("Overlay 50%"), `Expected Overlay 50% label, got "${ov50.label}"`);

    // Opacity slider -> 0% (100% Official = Red) and 100% (100% Ours = Blue)
    await evalJs(`(() => {
      const s = document.getElementById('gifOverlayOpacity');
      s.value = '0';
      s.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    const ov0 = await sampleCard("MismatchAnim");
    assert.deepEqual(ov0.rgba, [255, 0, 0, 255], "0% overlay must show 100% Official (Red)");

    await evalJs(`(() => {
      const s = document.getElementById('gifOverlayOpacity');
      s.value = '100';
      s.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    const ov100 = await sampleCard("MismatchAnim");
    assert.deepEqual(ov100.rgba, [0, 0, 255, 255], "100% overlay must show 100% Ours (Blue)");

    await evalJs(`(() => {
      const s = document.getElementById('gifOverlayOpacity');
      s.value = '50';
      s.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);

    // Frame step +1f in Overlay mode -> Frame 1: Official Green [0,255,0] + Ours Yellow [255,255,0] -> [128,255,0,255]
    await evalJs(`document.getElementById('btnGifNextFrame').click()`);
    const ovFrame1 = await sampleCard("MismatchAnim");
    assert.deepEqual(ovFrame1.rgba, [128, 255, 0, 255], "Overlay +1f lockstep frame 1 must blend Green + Yellow = [128,255,0,255]");
    await evalJs(`document.getElementById('btnGifSyncAll').click()`);

    // 3) Switch to Diff Highlight via keyboard shortcut 'D' & verify exact vs subtle vs high drift
    await evalJs(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true, cancelable: true }))`);
    await waitFor(
      `(() => {
        const cards = Array.from(document.querySelectorAll('#gifGrid .gif-card')).slice(0, 3);
        return cards.every((card) => {
          const c = card.querySelector('canvas.composite-canvas');
          return Boolean(c && c.dataset.compareMode === 'diff' && c.dataset.compositeRendered === '1');
        });
      })()`,
      8000,
      "top 3 cards rendered in diff highlight mode",
    );

    const diffMismatch = await sampleCard("MismatchAnim");
    const diffExact = await sampleCard("ExactAnim");
    const diffSubtle = await sampleCard("SubtleStatic");

    assert.deepEqual(diffMismatch.rgba, [255, 255, 0, 255], "Full-drift MismatchAnim must render blazing yellow diff highlight");
    assert.ok(diffMismatch.label.includes("100.0%"), `Expected 100.0% diff label on MismatchAnim, got "${diffMismatch.label}"`);
    assert.ok(diffExact.rgba[0] < 100 && diffExact.rgba[1] < 100, `ExactAnim identical pixels must be dimmed ghost, got ${JSON.stringify(diffExact.rgba)}`);
    assert.ok(diffExact.label.includes("0px (EXACT)"), `Expected 0px (EXACT) label on ExactAnim, got "${diffExact.label}"`);
    assert.equal(diffSubtle.rgba[0], 255, "Subtle 4-LSB drift must amplify to bright red/magenta heatmap");
    assert.equal(diffSubtle.rgba[3], 255, "Subtle diff highlight must be fully opaque");

    // 4) IntersectionObserver off-screen guard & visibilitychange hidden-tab 0-drain guard
    const energyAudit = await evalJs(`(() => {
      const cards = Array.from(document.querySelectorAll('#gifGrid .gif-card'));
      const lastCard = cards[cards.length - 1];
      const lastCanvas = lastCard.querySelector('canvas.composite-canvas');
      const offscreenSkipped = lastCanvas.dataset.compositeRendered !== '1';

      // Resume playback in diff mode, then hide tab -> rafActive false AND compositeDraws stops increasing
      document.getElementById('btnGifPlayPause').click();
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      const hiddenRaf = window.__BITDANCE_SYNC_PLAYER__.getState().rafActive;
      const drawsAtHide = window.__BITDANCE_SYNC_PLAYER__.getState().compositeDraws;
      // Even attempting frame step / opacity / visibility tick while hidden must not draw composites
      document.getElementById('btnGifNextFrame').click();
      const drawsWhileHidden = window.__BITDANCE_SYNC_PLAYER__.getState().compositeDraws;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
      return {
        offscreenSkipped,
        visibleCount: window.__BITDANCE_SYNC_PLAYER__.getState().visibleCardCount,
        hiddenRaf,
        drawsAtHide,
        drawsWhileHidden,
      };
    })()`);
    assert.equal(energyAudit.offscreenSkipped, true, "Off-screen cards below the fold must NOT be composited until intersecting viewport");
    assert.ok(energyAudit.visibleCount < 20, `Expected IntersectionObserver to limit visibleCards < 20 (got ${energyAudit.visibleCount})`);
    assert.equal(energyAudit.hiddenRaf, false, "Hidden tab must stop rAF immediately");
    assert.equal(energyAudit.drawsWhileHidden, energyAudit.drawsAtHide, "Hidden tab must incur 0 composite draws");

    // 5) Keyboard shortcuts O / D / V / S + typing-in-<input> guard + Sort modes + Reset Filters
    const shortcutAudit = await evalJs(`(() => {
      const searchEl = document.getElementById('gifSearch');
      searchEl.focus();
      for (const k of ['v', 'o', 's']) {
        searchEl.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      }
      const modeAfterTypingInInput = window.__BITDANCE_SYNC_PLAYER__.getState().compareMode;
      const sortAfterTypingInInput = window.__BITDANCE_SYNC_PLAYER__.getState().gifSort;
      searchEl.blur();

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', bubbles: true, cancelable: true }));
      const modeV = window.__BITDANCE_SYNC_PLAYER__.getState().compareMode;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', bubbles: true, cancelable: true }));
      const modeO = window.__BITDANCE_SYNC_PLAYER__.getState().compareMode;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true, cancelable: true }));
      const modeD = window.__BITDANCE_SYNC_PLAYER__.getState().compareMode;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', bubbles: true, cancelable: true }));

      const topTitles = () => Array.from(document.querySelectorAll('#gifGrid .gif-card .gif-title')).slice(0, 4).map((el) => el.textContent.trim());

      // Cycle S: default -> rmse_desc -> exact_first -> animated_first -> default
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true, cancelable: true }));
      const sort1 = window.__BITDANCE_SYNC_PLAYER__.getState().gifSort;
      const top1 = topTitles();
      const resetHighlighted = document.getElementById('btnGifResetFilters').classList.contains('has-filters');

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true, cancelable: true }));
      const sort2 = window.__BITDANCE_SYNC_PLAYER__.getState().gifSort;
      const top2 = topTitles();

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true, cancelable: true }));
      const sort3 = window.__BITDANCE_SYNC_PLAYER__.getState().gifSort;
      const top3 = topTitles();

      // Verify Reset Filters restores default sort
      document.getElementById('btnGifResetFilters').click();
      const sortAfterReset = window.__BITDANCE_SYNC_PLAYER__.getState().gifSort;
      const topAfterReset = topTitles();

      return {
        modeAfterTypingInInput,
        sortAfterTypingInInput,
        modeV, modeO, modeD,
        sort1, top1, resetHighlighted,
        sort2, top2,
        sort3, top3,
        sortAfterReset, topAfterReset,
      };
    })()`);

    assert.equal(shortcutAudit.modeAfterTypingInInput, "diff", "Typing V/O inside search input must NOT change compareMode");
    assert.equal(shortcutAudit.sortAfterTypingInInput, "default", "Typing S inside search input must NOT cycle sort");
    assert.equal(shortcutAudit.modeV, "side-by-side", "Key V must switch to Side-by-Side");
    assert.equal(shortcutAudit.modeO, "overlay", "Key O must switch to Overlay 50%");
    assert.equal(shortcutAudit.modeD, "diff", "Key D must switch to Diff Highlight");
    assert.equal(shortcutAudit.sort1, "rmse_desc", "First S press must switch to rmse_desc");
    assert.equal(shortcutAudit.top1[0], "MismatchAnim", "RMSE High→Low must surface MismatchAnim (42.5) first");
    assert.equal(shortcutAudit.top1[1], "SubtleStatic", "RMSE High→Low must place SubtleStatic (2.3) second");
    assert.equal(shortcutAudit.resetHighlighted, true, "Reset Filters pill must highlight when sort != default");
    assert.equal(shortcutAudit.sort2, "exact_first", "Second S press must switch to exact_first");
    assert.deepEqual(shortcutAudit.top2.slice(0, 2), ["ExactAnim", "ExactStatic"], "Exact 0px First must surface exact cards first");
    assert.equal(shortcutAudit.sort3, "animated_first", "Third S press must switch to animated_first");
    assert.deepEqual(shortcutAudit.top3.slice(0, 2), ["MismatchAnim", "ExactAnim"], "Animated First must surface animated cards (8f then 4f) first");
    assert.equal(shortcutAudit.sortAfterReset, "default", "Reset Filters must restore default sort");
    assert.deepEqual(shortcutAudit.topAfterReset, ["SubtleStatic", "ExactAnim", "MismatchAnim", "ExactStatic"]);

    // 6) Multi-terminal viewport audit across 360px, 390px, 820px, 1920px in all 3 compare modes
    const viewports = [
      { label: "mobile-360", width: 360, height: 800, mobile: true, checkTouch: true },
      { label: "mobile-390", width: 390, height: 844, mobile: true, checkTouch: true },
      { label: "tablet-820", width: 820, height: 1180, mobile: true, checkTouch: true },
      { label: "desktop-1920", width: 1920, height: 1080, mobile: false, checkTouch: false },
    ];
    for (const vp of viewports) {
      await cdp.send(
        "Emulation.setDeviceMetricsOverride",
        { width: vp.width, height: vp.height, deviceScaleFactor: vp.mobile ? 2 : 1, mobile: vp.mobile },
        sessionId,
      );
      for (const mode of ["side-by-side", "overlay", "diff"]) {
        await evalJs(`document.querySelector('#gifCompareModeGroup .seg-btn[data-compare-mode="${mode}"]').click()`);
        await new Promise((r) => setTimeout(r, 60));
        const vpAudit = await evalJs(`(() => {
          const segBtns = Array.from(document.querySelectorAll('#gifCompareModeGroup .seg-btn')).map((b) => {
            const r = b.getBoundingClientRect();
            return { text: b.textContent.trim(), w: r.width, h: r.height };
          });
          const slider = document.getElementById('gifOverlayOpacity');
          const sliderVisible = getComputedStyle(document.getElementById('gifOverlayOpacityWrap')).display !== 'none';
          const sliderRect = sliderVisible ? slider.getBoundingClientRect() : null;
          return {
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            segBtns,
            sliderVisible,
            sliderH: sliderRect ? sliderRect.height : 0,
          };
        })()`);
        assert.ok(
          vpAudit.scrollWidth <= vpAudit.innerWidth,
          `[${vp.label}/${mode}] Horizontal overflow: scrollWidth=${vpAudit.scrollWidth} > innerWidth=${vpAudit.innerWidth}`,
        );
        if (vp.checkTouch) {
          for (const b of vpAudit.segBtns) {
            assert.ok(
              b.w >= 43.9 && b.h >= 43.9,
              `[${vp.label}/${mode}] .seg-btn "${b.text}" < 44x44: ${b.w.toFixed(1)}x${b.h.toFixed(1)}`,
            );
          }
          if (mode === "overlay") {
            assert.equal(vpAudit.sliderVisible, true);
            assert.ok(vpAudit.sliderH >= 43.9, `[${vp.label}/overlay] Opacity slider height < 44px: ${vpAudit.sliderH.toFixed(1)}`);
          }
        }
      }
    }

    // 7) prefers-reduced-motion: reduce stays paused with 0 rAF in Overlay & Diff modes
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }, sessionId);
    await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] }, sessionId);
    await cdp.send("Page.navigate", { url: `${srv.baseUrl}/index.html?rm=1#showcase-gifs` }, sessionId);
    await waitFor(`document.querySelectorAll('#gifGrid .gif-card').length === 20`, 8000, "reduced-motion reload");
    await evalJs(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', bubbles: true, cancelable: true }))`);
    await waitFor(
      `(() => {
        const c = document.querySelector('#gifGrid .gif-card canvas.composite-canvas');
        return Boolean(c && c.dataset.compositeRendered === '1');
      })()`,
      8000,
      "reduced-motion overlay static frame rendered",
    );
    const rmState = await evalJs(`window.__BITDANCE_SYNC_PLAYER__.getState()`);
    assert.equal(rmState.gifPaused, true, "prefers-reduced-motion must stay paused in Overlay mode");
    assert.equal(rmState.rafActive, false, "prefers-reduced-motion must keep rAF inactive in Overlay mode");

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

export async function runW112WorkbenchCompareModesTests() {
  let passed = 0;
  const test = async (name, fn) => {
    await runTest(name, fn);
    passed++;
  };

  await test("W112-1: composeOverlayRgba, computeDiffHighlightRgba & sortShowcaseGifs produce exact mathematical results", () => {
    const red = new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 255]);
    const blueAndTrans = new Uint8ClampedArray([0, 0, 255, 255, 0, 0, 0, 0]);
    const ov50 = composeOverlayRgba(red, blueAndTrans, 0.5);
    assert.deepEqual(Array.from(ov50.slice(0, 4)), [128, 0, 128, 255], "50% opaque blend");
    assert.deepEqual(Array.from(ov50.slice(4, 8)), [255, 0, 0, 128], "50% opaque + transparent blend without black fringe");

    const ov0 = composeOverlayRgba(red, blueAndTrans, 0);
    assert.deepEqual(Array.from(ov0.slice(0, 4)), [255, 0, 0, 255], "0% returns Official");
    const ov100 = composeOverlayRgba(red, blueAndTrans, 1);
    assert.deepEqual(Array.from(ov100.slice(0, 4)), [0, 0, 255, 255], "100% returns Ours");
    assert.deepEqual(Array.from(ov100.slice(4, 8)), [0, 0, 0, 0], "100% preserves Ours transparency");

    // Diff highlight: exact pixel, transparent pixel, subtle 2-LSB drift, max 255 drift
    const a = new Uint8ClampedArray([
      100, 100, 100, 255,
      0, 0, 0, 0,
      100, 100, 100, 255,
      255, 0, 0, 255,
    ]);
    const b = new Uint8ClampedArray([
      100, 100, 100, 255,
      0, 0, 0, 0,
      102, 100, 100, 255,
      0, 255, 0, 255,
    ]);
    const diff = computeDiffHighlightRgba(a, b, 4);
    assert.equal(diff.totalPixels, 4);
    assert.equal(diff.diffPixels, 2);
    assert.equal(diff.maxDiff, 255);
    assert.ok(diff.data[0] < 50 && diff.data[3] >= 96, "Exact pixel dimmed ghost");
    assert.deepEqual(Array.from(diff.data.slice(4, 8)), [0, 0, 0, 0], "Transparent+transparent stays transparent");
    assert.equal(diff.data[8], 255, "Subtle 2-LSB drift amplified to bright heatmap R=255");
    assert.equal(diff.data[11], 255, "Subtle drift opaque");
    assert.deepEqual(Array.from(diff.data.slice(12, 16)), [255, 255, 0, 255], "Max 255 drift renders blazing yellow");

    // Sort modes
    const items = [
      { title: "Z_Static", rmse: 5, exact: false, isAnimated: false, framesEvaluated: 1 },
      { title: "A_Exact", rmse: 0, exact: true, isAnimated: false, framesEvaluated: 1 },
      { title: "B_Worst", rmse: 28, exact: false, isAnimated: true, framesEvaluated: 12 },
      { title: "C_Anim", rmse: 0, exact: true, isAnimated: true, framesEvaluated: 24 },
    ];
    assert.deepEqual(sortShowcaseGifs(items, "default").map((x) => x.title), ["Z_Static", "A_Exact", "B_Worst", "C_Anim"]);
    assert.deepEqual(sortShowcaseGifs(items, "rmse_desc").map((x) => x.title), ["B_Worst", "Z_Static", "A_Exact", "C_Anim"]);
    assert.deepEqual(sortShowcaseGifs(items, "exact_first").map((x) => x.title), ["A_Exact", "C_Anim", "Z_Static", "B_Worst"]);
    assert.deepEqual(sortShowcaseGifs(items, "animated_first").map((x) => x.title), ["C_Anim", "B_Worst", "A_Exact", "Z_Static"]);
  });

  await test("W112-2: Generated CSS/HTML/JS & CLI --audit-dir whitelist gate pass with compare modes, sort options & touch CSS", () => {
    const css = buildDashboardCss();
    const html = buildDashboardHtml();
    const js = buildDashboardJs();

    assert.doesNotThrow(() => new Function(js), "Generated dashboard.js must parse cleanly");
    assert.ok(html.includes('id="gifCompareModeGroup"'), "Missing #gifCompareModeGroup");
    assert.ok(html.includes('data-compare-mode="side-by-side"'), "Missing side-by-side pill");
    assert.ok(html.includes('data-compare-mode="overlay"'), "Missing overlay pill");
    assert.ok(html.includes('data-compare-mode="diff"'), "Missing diff pill");
    assert.ok(html.includes('id="gifOverlayOpacity"'), "Missing #gifOverlayOpacity slider");
    for (const val of ["default", "rmse_desc", "exact_first", "animated_first"]) {
      assert.ok(html.includes(`value="${val}"`), `Missing #gifSort option value="${val}"`);
    }
    assert.ok(css.includes(".seg-btn:focus-visible"), "Missing .seg-btn:focus-visible rule");
    assert.ok(css.includes(".seg-btn{min-height:44px;min-width:44px"), "Missing >=44px mobile touch rule for .seg-btn");
    assert.ok(css.includes(".gif-stage-composite{"), "Missing .gif-stage-composite styling");

    // Verify zero private repo paths or tokens in generated artifacts + CLI --audit-dir gate
    for (const text of [css, html, js]) {
      assert.ok(!text.includes("/Users/"), "Generated asset must not contain local user path");
      assert.ok(!text.includes("private-src"), "Generated asset must not contain private-src path");
    }

    const workDir = mkdtempSync(join(tmpdir(), "w112-audit-"));
    try {
      const inDir = join(workDir, "in");
      const outDir = join(workDir, "out");
      buildW112Fixture(inDir);
      const scriptPath = resolve(fileURLToPath(new URL("../scripts/build_acceptance_dashboard.mjs", import.meta.url)));
      execFileSync(
        process.execPath,
        [scriptPath, "--input-dir", inDir, "--out-dir", outDir, "--run-id", "w112-audit", "--commit-sha", "w112compare00001"],
        { stdio: "pipe" },
      );
      const auditOut = execFileSync(process.execPath, [scriptPath, "--audit-dir", outDir], { encoding: "utf8" });
      assert.ok(auditOut.includes("[whitelist-gate] PASSED"), `Unexpected audit output: ${auditOut}`);
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });

  await test("W112-3: Headless Chrome CDP live verification (Side-by-Side, Overlay 50% + slider, Diff Highlight, Sort, O/D/V/S, IntersectionObserver/visibilitychange, 360..1920px)", async () => {
    await runW112CdpGate();
  });

  console.log(`All ${passed} W112 workbench compare modes tests passed.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runW112WorkbenchCompareModesTests().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

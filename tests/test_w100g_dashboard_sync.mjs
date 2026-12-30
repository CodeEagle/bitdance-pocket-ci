#!/usr/bin/env node
/**
 * W100G Dashboard Equal-Size & Lockstep Frame-Sync Player Regression Suite
 * (`tests/test_w100g_dashboard_sync.mjs`).
 *
 * Verifies:
 *  - Deliverable A: Equal visual display size CSS (.showcase-gif, .gif-pane padding,
 *    Lightbox Fit .lb-fit-canvas, safe .stage.zoomed overflow, and shared canonical 1x/2x/4x sizing)
 *  - Deliverable B: Pure-JS GIF87a/GIF89a decoder (GCT, LCT, LZW, sub-rect,
 *    transparency index, disposal 0/1/2/3, all-zero vs explicit centisecond delays),
 *    lockstep frame-index synchronization, honest Static badge labeling,
 *    generated dashboard.js syntax validity, and full end-to-end buildAcceptanceDashboard
 *    whitelist verification.
 *  - Deliverable 3 (W100G Fix-R2b): Zero-dependency Headless Chrome CDP live DOM test
 *    verifying equal bounding rects, non-overlapping labels, honest Ours Static badge,
 *    Lightbox Fit/1x/2x/4x equal-size & safe 4x horizontal overflow (no left-edge clip),
 *    and Lockstep Pause / Next Frame / Prev Frame / Scrubber with live canvas RGB reads.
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
  computeLockstepFrameIndices,
  decodeGifBuffer,
} from "../scripts/build_acceptance_dashboard.mjs";

const HTTP_SCHEME = "http" + "://";
const WS_SCHEME = "ws" + "://";

/**
 * Minimal pure-JS GIF89a encoder for deterministic test fixtures.
 * Uses uncompressed-style LZW clear-code flushing so it handles arbitrary small frames cleanly.
 */
function encodeTestGif({ width, height, gct, frames }) {
  const out = [];
  const pushU16 = (v) => {
    out.push(v & 0xff, (v >> 8) & 0xff);
  };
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
  for (let i = 0; i < (1 << (sizePow + 1)) * 3; i++) {
    out.push(gct[i] ?? 0);
  }

  // NETSCAPE2.0 loop extension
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
    const disposal = f.disposal ?? 0;
    const hasTrans = f.transIndex !== undefined && f.transIndex !== null;
    const delayCs = f.delayCs ?? 0;
    const transIndex = hasTrans ? f.transIndex : 0;
    out.push(0x21, 0xf9, 0x04, ((disposal & 7) << 2) | (hasTrans ? 1 : 0));
    pushU16(delayCs);
    out.push(transIndex & 0xff, 0x00);

    const left = f.left ?? 0;
    const top = f.top ?? 0;
    const fw = f.width ?? width;
    const fh = f.height ?? height;
    const hasLct = Array.isArray(f.lct) && f.lct.length > 0;
    let lctPow = 0;
    if (hasLct) {
      const lc = f.lct.length / 3;
      while ((1 << (lctPow + 1)) < lc) lctPow++;
    }
    out.push(0x2c);
    pushU16(left);
    pushU16(top);
    pushU16(fw);
    pushU16(fh);
    out.push((hasLct ? 0x80 | (lctPow & 7) : 0) | (f.interlaced ? 0x40 : 0));
    if (hasLct) {
      for (let i = 0; i < (1 << (lctPow + 1)) * 3; i++) {
        out.push(f.lct[i] ?? 0);
      }
    }

    const minCodeSize = Math.max(2, hasLct ? lctPow + 1 : sizePow + 1);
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

/**
 * Minimal pure-JS RGBA PNG encoder for synthetic static reference fixtures.
 */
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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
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
  const idat = deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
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
      "--window-size=1440,960",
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

async function runHeadlessChromeCdpGate() {
  const chromeBin = findChromeBinary();
  assert.ok(
    chromeBin,
    "Headless Chrome/Chromium binary is required for W100G-CDP browser gate (set CHROME_BIN or install Chrome).",
  );

  const workDir = mkdtempSync(join(tmpdir(), "w100g-cdp-"));
  const profileDir = join(workDir, "chrome-profile");
  mkdirSync(profileDir, { recursive: true });
  let server = null;
  let chromeProc = null;
  let cdp = null;

  try {
    const inDir = join(workDir, "in");
    const outDir = join(workDir, "out");
    const platDir = join(inDir, "linux-x64");
    const gifsDir = join(platDir, "showcase-gifs");
    mkdirSync(gifsDir, { recursive: true });

    // Palette: 0=red, 1=green, 2=blue, 3=yellow
    const gct = [
      255, 0, 0,
      0, 255, 0,
      0, 0, 255,
      255, 255, 0,
    ];
    const makeSolidFrames = (w, h) =>
      [0, 1, 2, 3].map((colorIdx) => ({
        delayCs: 10,
        disposal: 1,
        indices: new Uint8Array(w * h).fill(colorIdx),
      }));

    // Pair 1: 64x64 4-frame animated Official GIF + 128x128 4-frame animated Ours GIF
    const offAnimGif = encodeTestGif({ width: 64, height: 64, gct, frames: makeSolidFrames(64, 64) });
    const oursAnimGif = encodeTestGif({ width: 128, height: 128, gct, frames: makeSolidFrames(128, 128) });
    writeFileSync(join(gifsDir, "official_anim.gif"), offAnimGif);
    writeFileSync(join(gifsDir, "ours_anim.gif"), oursAnimGif);

    // Pair 2: 56x56 static Official PNG + 112x112 static Ours GIF (1 frame)
    const offStaticPng = encodeSolidPng(56, 56, 20, 140, 220, 255);
    const oursStaticGif = encodeTestGif({
      width: 112,
      height: 112,
      gct,
      frames: [{ delayCs: 10, disposal: 1, indices: new Uint8Array(112 * 112).fill(2) }],
    });
    writeFileSync(join(gifsDir, "official_static.png"), offStaticPng);
    writeFileSync(join(gifsDir, "ours_static.gif"), oursStaticGif);

    const report = {
      ok: true,
      commitSha: "w100gfixr2b000000",
      sdkVersion: "0.1.10",
      bytecodeAbi: "qjbc-v1",
      functional: {
        scenariosPassed: 1,
        scenariosTotal: 1,
        controlsVisited: 10,
        controlsTotal: 10,
        runtimeExceptions: 0,
        layoutOverflowCount: 0,
      },
      functionalChecks: [
        { id: "c1", name: "CDP Smoke", routeId: "workspace", viewportId: "desktop", status: "PASS", durationMs: 4 },
      ],
      screenshots: [],
      showcaseGifs: [
        {
          id: "classic/AnimPair",
          name: "AnimPair_121092.pxc",
          canonicalName: "AnimPair",
          packTag: "classic",
          gifRelPath: "ours_anim.gif",
          officialRelPath: "official_anim.gif",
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
          exact: false,
          rmse: 12.5,
          ssim: 0.92,
          matchRatio: 0.95,
        },
        {
          id: "classic/StaticPair",
          name: "StaticPair_121092.pxc",
          canonicalName: "StaticPair",
          packTag: "classic",
          gifRelPath: "ours_static.gif",
          officialRelPath: "official_static.png",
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
          exact: true,
          rmse: 0,
          ssim: 1,
          matchRatio: 1,
        },
      ],
    };
    writeFileSync(join(platDir, "acceptance-report.json"), JSON.stringify(report));

    buildAcceptanceDashboard({
      inputDir: inDir,
      outDir,
      runId: "w100g-cdp",
      commitSha: "w100gfixr2b000000",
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
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false },
      sessionId,
    );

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

    await cdp.send("Page.navigate", { url: `${srv.baseUrl}/index.html#showcase-gifs` }, sessionId);

    // Wait until both cards and all 4 canvases are decoded & painted
    await waitFor(
      `(() => {
        const cards = document.querySelectorAll('#gifGrid .gif-card');
        if (cards.length !== 2) return false;
        const canvases = document.querySelectorAll('#gifGrid canvas.sync-canvas');
        if (canvases.length !== 4) return false;
        return Array.from(canvases).every((c) => Number(c.dataset.frameCount || 0) >= 1 && c.width > 0);
      })()`,
      10000,
      "grid canvases painted",
    );

    // 1) Grid Compare View checks: equal bounding sizes, >64px display, label non-overlap, Ours Static badge
    const gridAudit = await evalJs(`(() => {
      const cards = Array.from(document.querySelectorAll('#gifGrid .gif-card'));
      return cards.map((card) => {
        const title = card.querySelector('.gif-title')?.textContent?.trim() || '';
        const panes = Array.from(card.querySelectorAll('.gif-pane'));
        const offPane = panes[0];
        const oursPane = panes[1];
        const offCanvas = offPane.querySelector('canvas.sync-canvas');
        const oursCanvas = oursPane.querySelector('canvas.sync-canvas');
        const offLabel = offPane.querySelector('.gif-pane-label');
        const oursLabel = oursPane.querySelector('.gif-pane-label');
        const offRect = offCanvas.getBoundingClientRect();
        const oursRect = oursCanvas.getBoundingClientRect();
        const offLabelRect = offLabel.getBoundingClientRect();
        const oursLabelRect = oursLabel.getBoundingClientRect();
        return {
          title,
          offW: offRect.width,
          offH: offRect.height,
          oursW: oursRect.width,
          oursH: oursRect.height,
          offCanvasTop: offRect.top,
          oursCanvasTop: oursRect.top,
          offLabelBottom: offLabelRect.bottom,
          oursLabelBottom: oursLabelRect.bottom,
          offLabelText: offLabel.textContent.trim(),
          oursLabelText: oursLabel.textContent.trim(),
        };
      });
    })()`);

    assert.equal(gridAudit.length, 2, "Expected 2 showcase cards in grid");
    for (const card of gridAudit) {
      assert.ok(
        Math.abs(card.offW - card.oursW) <= 1 && Math.abs(card.offH - card.oursH) <= 1,
        `Grid equal-size mismatch for ${card.title}: official=${card.offW}x${card.offH}, ours=${card.oursW}x${card.oursH}`,
      );
      assert.ok(card.offW > 64, `Grid canvas for ${card.title} must upscale > 64px (got ${card.offW})`);
      assert.ok(
        card.offLabelBottom <= card.offCanvasTop + 1,
        `Official label overlaps canvas on ${card.title}: labelBottom=${card.offLabelBottom}, canvasTop=${card.offCanvasTop}`,
      );
      assert.ok(
        card.oursLabelBottom <= card.oursCanvasTop + 1,
        `Ours label overlaps canvas on ${card.title}: labelBottom=${card.oursLabelBottom}, canvasTop=${card.oursCanvasTop}`,
      );
    }
    const staticCard = gridAudit.find((c) => c.title === "StaticPair");
    assert.ok(staticCard, "StaticPair card must be rendered");
    assert.ok(
      staticCard.oursLabelText.includes("Ours Static"),
      `Static card must display honest "Ours Static" badge (got "${staticCard.oursLabelText}")`,
    );

    // 2) Open Lightbox on AnimPair (sorted first due to rmse_desc: 12.5 > 0)
    await evalJs(`document.querySelector('#gifGrid .gif-card[data-gidx="0"]').click()`);
    await waitFor(
      `(() => {
        const modal = document.getElementById('lightboxModal');
        if (!modal || !modal.classList.contains('open')) return false;
        const off = document.querySelector('#lbBody canvas.lb-sync-canvas[data-role="official"]');
        const ours = document.querySelector('#lbBody canvas.lb-sync-canvas[data-role="ours"]');
        return Boolean(off && ours && Number(off.dataset.frameCount || 0) === 4 && Number(ours.dataset.frameCount || 0) === 4);
      })()`,
      8000,
      "lightbox canvases painted",
    );

    // Step through Fit -> 1x -> 2x -> 4x and verify equal visual sizes at every zoom level
    const expectedZoomLabels = ["Zoom: Fit", "Zoom: 1x", "Zoom: 2x", "Zoom: 4x"];
    for (let z = 0; z < expectedZoomLabels.length; z++) {
      if (z > 0) {
        await evalJs(`document.getElementById('btnZoom').click()`);
        await waitFor(
          `(() => {
            const off = document.querySelector('#lbBody canvas.lb-sync-canvas[data-role="official"]');
            const ours = document.querySelector('#lbBody canvas.lb-sync-canvas[data-role="ours"]');
            return Boolean(off && ours && Number(off.dataset.frameCount || 0) === 4 && Number(ours.dataset.frameCount || 0) === 4);
          })()`,
          5000,
          `lightbox zoom ${expectedZoomLabels[z]} repainted`,
        );
      }
      const zoomAudit = await evalJs(`(() => {
        const btnText = document.getElementById('btnZoom').textContent.trim();
        const off = document.querySelector('#lbBody canvas.lb-sync-canvas[data-role="official"]');
        const ours = document.querySelector('#lbBody canvas.lb-sync-canvas[data-role="ours"]');
        const offR = off.getBoundingClientRect();
        const oursR = ours.getBoundingClientRect();
        return { btnText, offW: offR.width, offH: offR.height, oursW: oursR.width, oursH: oursR.height };
      })()`);
      assert.equal(zoomAudit.btnText, expectedZoomLabels[z], `Unexpected zoom button label at step ${z}`);
      assert.ok(
        Math.abs(zoomAudit.offW - zoomAudit.oursW) <= 1 && Math.abs(zoomAudit.offH - zoomAudit.oursH) <= 1,
        `Lightbox ${zoomAudit.btnText} equal-size mismatch: off=${zoomAudit.offW}x${zoomAudit.offH}, ours=${zoomAudit.oursW}x${zoomAudit.oursH}`,
      );
    }

    // At 4x (canvas targetPx = 512px), narrow viewport to 960x800 so each 2-col .stage is ~420px wide (< 512px)
    // and assert horizontal overflow has zero unscrollable left-edge clipping!
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      { width: 960, height: 800, deviceScaleFactor: 1, mobile: false },
      sessionId,
    );
    const overflowAudit = await evalJs(`(() => {
      const stages = Array.from(document.querySelectorAll('#lbBody .stage.zoomed'));
      return stages.map((stage) => {
        stage.scrollLeft = 0;
        const canvas = stage.querySelector('canvas.lb-sync-canvas');
        const sr = stage.getBoundingClientRect();
        const cr = canvas.getBoundingClientRect();
        const maxScroll = Math.max(0, stage.scrollWidth - stage.clientWidth);
        stage.scrollLeft = maxScroll;
        const crRight = canvas.getBoundingClientRect();
        stage.scrollLeft = 0;
        return {
          role: canvas.dataset.role,
          scrollWidth: stage.scrollWidth,
          clientWidth: stage.clientWidth,
          stageLeft: sr.left,
          canvasLeftAtZero: cr.left,
          stageRight: sr.right,
          canvasRightAtMax: crRight.right,
        };
      });
    })()`);
    assert.equal(overflowAudit.length, 2, "Expected 2 zoomed stages at 4x");
    for (const st of overflowAudit) {
      assert.ok(
        st.scrollWidth > st.clientWidth,
        `Expected horizontal overflow at 4x in 960px viewport for ${st.role} (scrollWidth=${st.scrollWidth}, clientWidth=${st.clientWidth})`,
      );
      assert.ok(
        st.canvasLeftAtZero >= st.stageLeft - 1,
        `Left-edge clipping detected at scrollLeft=0 for ${st.role}: canvasLeft=${st.canvasLeftAtZero}, stageLeft=${st.stageLeft}`,
      );
      assert.ok(
        st.canvasRightAtMax <= st.stageRight + 1,
        `Right edge unreachable at max scrollLeft for ${st.role}: canvasRight=${st.canvasRightAtMax}, stageRight=${st.stageRight}`,
      );
    }

    // Restore 1440x960 and test Lockstep Controls: Pause, Next Frame x2, Prev Frame, Scrubber -> Frame 3
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false },
      sessionId,
    );
    const readLightboxPair = () =>
      evalJs(`(() => {
        const off = document.querySelector('#lbBody canvas.lb-sync-canvas[data-role="official"]');
        const ours = document.querySelector('#lbBody canvas.lb-sync-canvas[data-role="ours"]');
        const sampleCenter = (c) => {
          const ctx = c.getContext('2d');
          const d = ctx.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
          return [d[0], d[1], d[2], d[3]];
        };
        return {
          paused: window.__BITDANCE_SYNC_PLAYER__.getState().lbPaused,
          offIdx: Number(off.dataset.frameIndex),
          oursIdx: Number(ours.dataset.frameIndex),
          offRgba: sampleCenter(off),
          oursRgba: sampleCenter(ours),
          scrubberVal: document.getElementById('lbFrameScrubber').value,
          readout: document.getElementById('lbFrameReadout').textContent.trim(),
        };
      })()`);

    const expectedFrameRgba = [
      [255, 0, 0, 255],
      [0, 255, 0, 255],
      [0, 0, 255, 255],
      [255, 255, 0, 255],
    ];

    // Click Pause
    await evalJs(`document.getElementById('btnLbPlayPause').click()`);
    const s0 = await readLightboxPair();
    assert.equal(s0.paused, true, "Lightbox must be paused after clicking Pause");
    assert.equal(s0.offIdx, s0.oursIdx, `Paused lockstep mismatch: off=${s0.offIdx}, ours=${s0.oursIdx}`);
    assert.deepEqual(s0.offRgba, expectedFrameRgba[s0.offIdx], "Official center pixel mismatch after Pause");
    assert.deepEqual(s0.oursRgba, expectedFrameRgba[s0.oursIdx], "Ours center pixel mismatch after Pause");

    // Click Next Frame #1
    await evalJs(`document.getElementById('btnLbNextFrame').click()`);
    const s1 = await readLightboxPair();
    const exp1 = (s0.offIdx + 1) % 4;
    assert.equal(s1.offIdx, exp1, `Next Frame #1 official expected ${exp1}, got ${s1.offIdx}`);
    assert.equal(s1.oursIdx, exp1, `Next Frame #1 ours expected ${exp1}, got ${s1.oursIdx}`);
    assert.deepEqual(s1.offRgba, expectedFrameRgba[exp1], "Official RGB did not advance on Next Frame #1");
    assert.deepEqual(s1.oursRgba, expectedFrameRgba[exp1], "Ours RGB did not advance on Next Frame #1");

    // Click Next Frame #2
    await evalJs(`document.getElementById('btnLbNextFrame').click()`);
    const s2 = await readLightboxPair();
    const exp2 = (s0.offIdx + 2) % 4;
    assert.equal(s2.offIdx, exp2, `Next Frame #2 official expected ${exp2}, got ${s2.offIdx}`);
    assert.equal(s2.oursIdx, exp2, `Next Frame #2 ours expected ${exp2}, got ${s2.oursIdx}`);
    assert.deepEqual(s2.offRgba, expectedFrameRgba[exp2], "Official RGB did not advance on Next Frame #2");
    assert.deepEqual(s2.oursRgba, expectedFrameRgba[exp2], "Ours RGB did not advance on Next Frame #2");

    // Click Prev Frame
    await evalJs(`document.getElementById('btnLbPrevFrame').click()`);
    const s3 = await readLightboxPair();
    assert.equal(s3.offIdx, exp1, `Prev Frame official expected ${exp1}, got ${s3.offIdx}`);
    assert.equal(s3.oursIdx, exp1, `Prev Frame ours expected ${exp1}, got ${s3.oursIdx}`);
    assert.deepEqual(s3.offRgba, expectedFrameRgba[exp1], "Official RGB mismatch on Prev Frame");
    assert.deepEqual(s3.oursRgba, expectedFrameRgba[exp1], "Ours RGB mismatch on Prev Frame");

    // Scrub directly to frame 3 (yellow)
    await evalJs(`(() => {
      const sc = document.getElementById('lbFrameScrubber');
      sc.value = '3';
      sc.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    const s4 = await readLightboxPair();
    assert.equal(s4.offIdx, 3, `Scrubber official expected 3, got ${s4.offIdx}`);
    assert.equal(s4.oursIdx, 3, `Scrubber ours expected 3, got ${s4.oursIdx}`);
    assert.equal(s4.scrubberVal, "3");
    assert.equal(s4.readout, "Frame 4 / 4");
    assert.deepEqual(s4.offRgba, expectedFrameRgba[3], "Official RGB must jump to frame 3 yellow");
    assert.deepEqual(s4.oursRgba, expectedFrameRgba[3], "Ours RGB must jump to frame 3 yellow");

    assert.equal(consoleErrors.length, 0, `Expected 0 console errors, got: ${consoleErrors.join(" | ")}`);
    assert.equal(uncaughtExceptions.length, 0, `Expected 0 uncaught exceptions, got: ${uncaughtExceptions.join(" | ")}`);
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

export async function runW100gDashboardSyncTests() {
  let passed = 0;
  const test = async (name, fn) => {
    await runTest(name, fn);
    passed++;
  };

  await test("W100G-A1: CSS enforces equal visual bounding box (.showcase-gif 100% + .gif-pane top padding + .lb-fit-canvas + safe .stage.zoomed overflow)", () => {
    const css = buildDashboardCss();
    assert.ok(
      css.includes(".showcase-gif{width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain;image-rendering:pixelated;image-rendering:crisp-edges;display:block}"),
      "Missing full-box .showcase-gif CSS rule",
    );
    assert.ok(css.includes("padding:24px 6px 6px"), "Missing .gif-pane top padding to clear label");
    assert.ok(
      css.includes(".lb-fit-canvas{width:min(420px,100%);height:min(420px,60vh);"),
      "Missing equal-size .lb-fit-canvas rule for Lightbox Fit mode",
    );
    assert.ok(css.includes(".stage img,.stage canvas{"), "Missing .stage canvas sizing rule");
    assert.ok(css.includes(".stage.zoomed{align-items:flex-start}"), "Missing .stage.zoomed safe horizontal overflow rule");
  });

  await test("W100G-A2/B: Generated dashboard.js is valid JS, uses dual-<canvas> lockstep player, equal Lightbox zoom & honest Static badge", () => {
    const html = buildDashboardHtml();
    const js = buildDashboardJs();

    assert.doesNotThrow(() => new Function(js), "Generated dashboard.js must parse with zero syntax errors");

    assert.ok(html.includes('id="btnGifPlayPause"'), "Missing global Pause/Play button");
    assert.ok(html.includes('id="btnGifSyncAll"'), "Missing global Sync Frame 0 button");

    assert.ok(js.includes('<canvas class="showcase-gif sync-canvas"'), "Grid must use <canvas class=\"showcase-gif sync-canvas\">");
    assert.ok(!js.includes('<img class="showcase-gif" data-base-src'), "Grid must not use unsynced <img> for showcase pairs");
    assert.ok(js.includes("IntersectionObserver"), "Must lazily decode/paint only visible cards via IntersectionObserver");
    assert.ok(js.includes("MAX_SEQ_CACHE"), "Must enforce bounded LRU sequence cache");
    assert.ok(js.includes("const baseDisplayW = logicalW <= 64 ? logicalW * 2 : logicalW;"), "Lightbox zoom must compute one shared canonical baseDisplayW");
    assert.ok(js.includes('id="btnLbPlayPause"'), "Lightbox missing Play/Pause button");
    assert.ok(js.includes('id="btnLbPrevFrame"'), "Lightbox missing Prev Frame button");
    assert.ok(js.includes('id="btnLbNextFrame"'), "Lightbox missing Next Frame button");
    assert.ok(js.includes('id="lbFrameScrubber"'), "Lightbox missing Frame Scrubber");
    assert.ok(js.includes('id="lbFrameReadout"'), "Lightbox missing Frame readout");
    assert.ok(js.includes('"Ours Static · "'), "Static showcases must render honest Ours Static badge");
    assert.ok(js.includes("canvas.dataset.frameIndex = String(idx)"), "paintCanvasFrame must update canvas.dataset.frameIndex");
  });

  await test("W100G-B1: decodeGifBuffer decodes GCT, LCT, sub-rect, transparency, disposal 0/1/2/3 & explicit centisecond delays", () => {
    const gct = [
      255, 0, 0,
      0, 255, 0,
      0, 0, 255,
      255, 255, 255,
    ];
    const gifBytes = encodeTestGif({
      width: 2,
      height: 2,
      gct,
      frames: [
        { delayCs: 3, disposal: 1, indices: [0, 0, 0, 0] },
        { delayCs: 5, disposal: 2, transIndex: 3, left: 1, top: 0, width: 1, height: 1, indices: [1] },
        {
          delayCs: 2,
          disposal: 3,
          left: 0,
          top: 1,
          width: 1,
          height: 1,
          lct: [255, 255, 0, 0, 0, 0],
          indices: [0],
        },
        { delayCs: 1, disposal: 0, transIndex: 0, left: 0, top: 0, width: 1, height: 1, indices: [0] },
      ],
    });

    const seq = decodeGifBuffer(gifBytes);
    assert.equal(seq.width, 2);
    assert.equal(seq.height, 2);
    assert.equal(seq.isAnimated, true);
    assert.equal(seq.frames.length, 4);
    assert.deepEqual(
      seq.frames.map((f) => [f.delayMs, f.startMs, f.endMs]),
      [
        [30, 0, 30],
        [50, 30, 80],
        [20, 80, 100],
        [10, 100, 110],
      ],
    );
    assert.equal(seq.totalDurationMs, 110);

    assert.deepEqual(Array.from(seq.frames[0].imageData.data.slice(0, 4)), [255, 0, 0, 255]);
    assert.deepEqual(Array.from(seq.frames[1].imageData.data.slice(4, 8)), [0, 255, 0, 255]);
    assert.deepEqual(Array.from(seq.frames[1].imageData.data.slice(0, 4)), [255, 0, 0, 255]);
    assert.deepEqual(Array.from(seq.frames[2].imageData.data.slice(4, 8)), [0, 0, 0, 0]);
    assert.deepEqual(Array.from(seq.frames[2].imageData.data.slice(8, 12)), [255, 255, 0, 255]);
    assert.deepEqual(Array.from(seq.frames[3].imageData.data.slice(8, 12)), [255, 0, 0, 255]);
    assert.deepEqual(Array.from(seq.frames[3].imageData.data.slice(0, 4)), [255, 0, 0, 255]);
  });

  await test("W100G-B2: decodeGifBuffer applies 10cs (100ms) fallback only when ALL frame delays are 0", () => {
    const gct = [255, 0, 0, 0, 0, 255];
    const zeroDelayGif = encodeTestGif({
      width: 1,
      height: 1,
      gct,
      frames: [
        { delayCs: 0, indices: [0] },
        { delayCs: 0, indices: [1] },
        { delayCs: 0, indices: [0] },
      ],
    });
    const seq = decodeGifBuffer(zeroDelayGif);
    assert.equal(seq.frames.length, 3);
    assert.deepEqual(seq.frames.map((f) => f.delayMs), [100, 100, 100]);
    assert.equal(seq.totalDurationMs, 300);
  });

  await test("W100G-B3: computeLockstepFrameIndices guarantees 0ms drift for matched durations and shared wrap for mismatched durations", () => {
    const makeSeq = (count, delayMs) => {
      const frames = [];
      for (let i = 0; i < count; i++) {
        frames.push({ startMs: i * delayMs, endMs: (i + 1) * delayMs, delayMs });
      }
      return { frames, totalDurationMs: count * delayMs, isAnimated: count > 1 };
    };

    const off30 = makeSeq(30, 30);
    const ours30 = makeSeq(30, 31);
    for (const ms of [0, 31, 155, 465, 929, 930, 1860]) {
      const lock = computeLockstepFrameIndices(off30, ours30, ms);
      assert.equal(lock.cycleMs, ours30.totalDurationMs);
      assert.equal(lock.officialIdx, lock.oursIdx, `Frame drift detected at ${ms}ms`);
    }

    const off10 = makeSeq(10, 100);
    const ours25 = makeSeq(25, 100);
    const mid = computeLockstepFrameIndices(off10, ours25, 1250);
    assert.equal(mid.cycleMs, 2500);
    assert.equal(mid.officialIdx, 5);
    assert.equal(mid.oursIdx, 12);
    const wrap = computeLockstepFrameIndices(off10, ours25, 2500);
    assert.equal(wrap.officialIdx, 0);
    assert.equal(wrap.oursIdx, 0);

    const staticOff = makeSeq(1, 1000);
    const st = computeLockstepFrameIndices(staticOff, ours25, 500);
    assert.equal(st.officialIdx, 0);
    assert.equal(st.oursIdx, 5);
  });

  await test("W100G-E2E: buildAcceptanceDashboard emits clean whitelisted site with paired showcase GIFs", () => {
    const workDir = mkdtempSync(join(tmpdir(), "w100g-dash-"));
    try {
      const inDir = join(workDir, "in");
      const outDir = join(workDir, "out");
      const platDir = join(inDir, "linux-x64");
      const gifsDir = join(platDir, "showcase-gifs");
      mkdirSync(gifsDir, { recursive: true });

      const gct = [255, 0, 0, 0, 255, 0];
      const offGif = encodeTestGif({
        width: 2,
        height: 2,
        gct,
        frames: [
          { delayCs: 3, indices: [0, 0, 0, 0] },
          { delayCs: 3, indices: [1, 1, 1, 1] },
        ],
      });
      writeFileSync(join(gifsDir, "official_demo.gif"), offGif);
      writeFileSync(join(gifsDir, "ours_demo.gif"), offGif);

      const report = {
        ok: true,
        commitSha: "abcdef1234567890",
        sdkVersion: "0.1.10",
        bytecodeAbi: "qjbc-v1",
        functional: {
          scenariosPassed: 1,
          scenariosTotal: 1,
          controlsVisited: 10,
          controlsTotal: 10,
          runtimeExceptions: 0,
          layoutOverflowCount: 0,
        },
        functionalChecks: [
          { id: "c1", name: "Smoke", routeId: "workspace", viewportId: "desktop", status: "PASS", durationMs: 5 },
        ],
        screenshots: [],
        showcaseGifs: [
          {
            id: "classic/Demo",
            name: "Demo_121092.pxc",
            canonicalName: "Demo",
            packTag: "classic",
            gifRelPath: "ours_demo.gif",
            officialRelPath: "official_demo.gif",
            officialKind: "gif",
            officialIsAnimated: true,
            officialFrames: 2,
            officialDurationSec: 0.06,
            officialWidth: 64,
            officialHeight: 64,
            officialSource: "official-app",
            width: 64,
            height: 64,
            renderedWidth: 128,
            renderedHeight: 128,
            framesTotal: 2,
            framesEvaluated: 2,
            framesExported: 2,
            framesUnique: 2,
            fps: 30,
            rawFps: 30,
            isAnimated: true,
            exact: true,
            rmse: 0,
            ssim: 1,
            matchRatio: 1,
          },
        ],
      };
      writeFileSync(join(platDir, "acceptance-report.json"), JSON.stringify(report));

      const built = buildAcceptanceDashboard({
        inputDir: inDir,
        outDir,
        runId: "w100g-test",
        commitSha: "abcdef1234567890",
      });
      assert.equal(built.whitelistAudit.ok, true);
      assert.equal(built.data.summary.showcaseGifsTotal, 1);
      assert.ok(existsSync(join(outDir, "index.html")));
      assert.ok(existsSync(join(outDir, "assets", "dashboard.css")));
      assert.ok(existsSync(join(outDir, "assets", "dashboard.js")));
      assert.ok(existsSync(join(outDir, "showcase-gifs", "official_demo.gif")));
      assert.ok(existsSync(join(outDir, "showcase-gifs", "ours_demo.gif")));
      const builtJs = readFileSync(join(outDir, "assets", "dashboard.js"), "utf8");
      assert.doesNotThrow(() => new Function(builtJs));
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });

  await test("W100G-CDP: Headless Chrome live DOM equal-size, safe 4x overflow & lockstep controls (0 console/page errors)", async () => {
    await runHeadlessChromeCdpGate();
  });

  console.log(`All ${passed} W100G dashboard sync tests passed.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runW100gDashboardSyncTests().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

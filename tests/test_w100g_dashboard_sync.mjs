#!/usr/bin/env node
/**
 * W100G Dashboard Equal-Size & Lockstep Frame-Sync Player Regression Suite
 * (`tests/test_w100g_dashboard_sync.mjs`).
 *
 * Verifies:
 *  - Deliverable A: Equal visual display size CSS (.showcase-gif, .gif-pane padding,
 *    Lightbox Fit .lb-fit-canvas and shared canonical 1x/2x/4x targetPx sizing)
 *  - Deliverable B: Pure-JS GIF87a/GIF89a decoder (GCT, LCT, LZW, sub-rect,
 *    transparency index, disposal 0/1/2/3, all-zero vs explicit centisecond delays),
 *    lockstep frame-index synchronization, honest Static badge labeling,
 *    generated dashboard.js syntax validity, and full end-to-end buildAcceptanceDashboard
 *    whitelist verification.
 */

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import {
  buildAcceptanceDashboard,
  buildDashboardCss,
  buildDashboardHtml,
  buildDashboardJs,
  computeLockstepFrameIndices,
  decodeGifBuffer,
} from "../scripts/build_acceptance_dashboard.mjs";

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
  // GCT flag (0x80) | color res 7 (0x70) | size code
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
    // Emit clearCode periodically so table never overflows initial codeSize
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
    // Graphic Control Extension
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

function runTest(name, fn) {
  fn();
  console.log(`  ✓ ${name}`);
}

export function runW100gDashboardSyncTests() {
  let passed = 0;
  const test = (name, fn) => {
    runTest(name, fn);
    passed++;
  };

  test("W100G-A1: CSS enforces equal visual bounding box (.showcase-gif 100% + .gif-pane top padding + .lb-fit-canvas)", () => {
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
  });

  test("W100G-A2/B: Generated dashboard.js is valid JS, uses dual-<canvas> lockstep player, equal Lightbox zoom & honest Static badge", () => {
    const html = buildDashboardHtml();
    const js = buildDashboardJs();

    // Syntax check generated browser bundle
    assert.doesNotThrow(() => new Function(js), "Generated dashboard.js must parse with zero syntax errors");

    // Global player controls in HTML
    assert.ok(html.includes('id="btnGifPlayPause"'), "Missing global Pause/Play button");
    assert.ok(html.includes('id="btnGifSyncAll"'), "Missing global Sync Frame 0 button");

    // Dual-<canvas> sync player & Lightbox controls in JS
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
  });

  test("W100G-B1: decodeGifBuffer decodes GCT, LCT, sub-rect, transparency, disposal 0/1/2/3 & explicit centisecond delays", () => {
    // 2x2 GIF with 4 colors: 0=red, 1=green, 2=blue, 3=white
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
        // Frame 0 (3cs = 30ms): full red, disposal 1 (keep)
        { delayCs: 3, disposal: 1, indices: [0, 0, 0, 0] },
        // Frame 1 (5cs = 50ms): 1x1 green at (1,0), transIndex=3, disposal 2 (clear sub-rect to transparent)
        { delayCs: 5, disposal: 2, transIndex: 3, left: 1, top: 0, width: 1, height: 1, indices: [1] },
        // Frame 2 (2cs = 20ms): 1x1 LCT yellow at (0,1), disposal 3 (restore previous)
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
        // Frame 3 (1cs = 10ms — preserved since not all-zero): 1x1 transparent skip at (0,0)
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

    // Frame 0: pixel (0,0) is red
    assert.deepEqual(Array.from(seq.frames[0].imageData.data.slice(0, 4)), [255, 0, 0, 255]);
    // Frame 1: pixel (1,0) is green, (0,0) remains red
    assert.deepEqual(Array.from(seq.frames[1].imageData.data.slice(4, 8)), [0, 255, 0, 255]);
    assert.deepEqual(Array.from(seq.frames[1].imageData.data.slice(0, 4)), [255, 0, 0, 255]);
    // Frame 2: pixel (1,0) was cleared by frame 1 disposal=2, pixel (0,1) is LCT yellow
    assert.deepEqual(Array.from(seq.frames[2].imageData.data.slice(4, 8)), [0, 0, 0, 0]);
    assert.deepEqual(Array.from(seq.frames[2].imageData.data.slice(8, 12)), [255, 255, 0, 255]);
    // Frame 3: pixel (0,1) restored to red by frame 2 disposal=3, pixel (0,0) untouched due to transIndex
    assert.deepEqual(Array.from(seq.frames[3].imageData.data.slice(8, 12)), [255, 0, 0, 255]);
    assert.deepEqual(Array.from(seq.frames[3].imageData.data.slice(0, 4)), [255, 0, 0, 255]);
  });

  test("W100G-B2: decodeGifBuffer applies 10cs (100ms) fallback only when ALL frame delays are 0", () => {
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

  test("W100G-B3: computeLockstepFrameIndices guarantees 0ms drift for matched durations and shared wrap for mismatched durations", () => {
    const makeSeq = (count, delayMs) => {
      const frames = [];
      for (let i = 0; i < count; i++) {
        frames.push({ startMs: i * delayMs, endMs: (i + 1) * delayMs, delayMs });
      }
      return { frames, totalDurationMs: count * delayMs, isAnimated: count > 1 };
    };

    // Near-equal durations (900ms vs 930ms, diff=30ms <= 80ms) with same 30 frames -> exact lockstep
    const off30 = makeSeq(30, 30);
    const ours30 = makeSeq(30, 31);
    for (const ms of [0, 31, 155, 465, 929, 930, 1860]) {
      const lock = computeLockstepFrameIndices(off30, ours30, ms);
      assert.equal(lock.cycleMs, ours30.totalDurationMs);
      assert.equal(lock.officialIdx, lock.oursIdx, `Frame drift detected at ${ms}ms`);
    }

    // Mismatched durations (1000ms vs 2500ms) -> shared loop cycle wraps together
    const off10 = makeSeq(10, 100);
    const ours25 = makeSeq(25, 100);
    const mid = computeLockstepFrameIndices(off10, ours25, 1250);
    assert.equal(mid.cycleMs, 2500);
    assert.equal(mid.officialIdx, 5);
    assert.equal(mid.oursIdx, 12);
    const wrap = computeLockstepFrameIndices(off10, ours25, 2500);
    assert.equal(wrap.officialIdx, 0);
    assert.equal(wrap.oursIdx, 0);

    // Static Official + Animated Ours
    const staticOff = makeSeq(1, 1000);
    const st = computeLockstepFrameIndices(staticOff, ours25, 500);
    assert.equal(st.officialIdx, 0);
    assert.equal(st.oursIdx, 5);
  });

  test("W100G-E2E: buildAcceptanceDashboard emits clean whitelisted site with paired showcase GIFs", () => {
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

  console.log(`All ${passed} W100G dashboard sync tests passed.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runW100gDashboardSyncTests();
}

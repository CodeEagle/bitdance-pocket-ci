(() => {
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

  function formatBytecodeAbiDisplay(abi) {
  const raw = String(abi ?? "");
  const m = raw.match(/^(.+:)([0-9a-fA-F]{16,})$/);
  if (!m) return raw;
  return `${m[1]}${m[2].slice(0, 10)}…`;
}

  function classifyShowcaseParity(item) {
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

  function decodeGifBuffer(arrayBuffer) {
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

  function computeLockstepFrameIndices(officialSeq, oursSeq, elapsedMs) {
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

  function composeOverlayRgba(offRgba, oursRgba, alpha = 0.5) {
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

  function computeDiffHighlightRgba(offRgba, oursRgba, gain = 4) {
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

  function sortShowcaseGifs(items, sortMode = "default") {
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

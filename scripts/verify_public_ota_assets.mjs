#!/usr/bin/env node
/**
 * BitDancePocketCI 公仓 OTA 产物安全白名单与签名/SHA-256 完整性门禁 (`scripts/verify_public_ota_assets.mjs`)
 *
 * 在发布至公仓 `CodeEagle/bitdance-pocket-ci` GitHub Releases 前强制校验：
 *   1. 目录扁平化且仅允许白名单扩展名 (`.json`, `.bin`, `.zip`, `.sha256`)；
 *      绝对禁止任何 `.pxc`、`.ts`、`.tsx`、`.dart`、`.pem`、`.key` 或私有源码泄漏。
 *   2. 严禁任何 JSON/文本产物包含私钥或 Token 字样。
 *   3. 严格校验 `ota-latest.json` Ed25519 签名、每份分片文件与整包 ZIP 的字节长度 + SHA-256、
 *      以及 `pak.parts` 按 offset 拼接后的完整 `pak.sha256`。
 */

import { createHash, createPublicKey, verify } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED_EXTENSIONS = new Set([".json", ".bin", ".zip", ".sha256"]);
const FORBIDDEN_SECRET_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/i,
  /"privateKeyPem"\s*:/,
  /PRIVATE_REPO_TOKEN/,
  /ghp_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
];
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
export const DEFAULT_PRODUCTION_OTA_KEY_ID = "bitdance-ota-ed25519-v1";
export const DEFAULT_PRODUCTION_OTA_PUBLIC_KEY_BASE64 = "b43ge4w2F/XvX9GdOhwEd3QCHdv17dp1RS+Pek4NX9I=";

function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function parsePublicKeyBase64(b64) {
  const raw = Buffer.from(String(b64 || ""), "base64");
  if (raw.length !== 32) {
    throw new Error(`Invalid Ed25519 publicKeyBase64 length: ${raw.length}`);
  }
  return createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, raw]),
    format: "der",
    type: "spki",
  });
}

export function verifyPublicOtaAssetsDir({
  dir,
  publicConfigPath = "",
  publicKeyBase64 = "",
  expectedKeyId = "",
  allowEphemeralKey = false,
} = {}) {
  const absDir = resolve(dir);
  if (!existsSync(absDir) || !statSync(absDir).isDirectory()) {
    throw new Error(`OTA asset directory does not exist: ${absDir}`);
  }

  const entries = readdirSync(absDir, { withFileTypes: true });
  if (entries.length === 0) {
    throw new Error(`OTA asset directory is empty: ${absDir}`);
  }

  const fileNames = new Set();
  for (const entry of entries) {
    if (entry.isDirectory()) {
      throw new Error(`Public OTA directory must be flat; unexpected subdirectory: ${entry.name}`);
    }
    if (!entry.isFile()) {
      throw new Error(`Unexpected non-file entry in OTA directory: ${entry.name}`);
    }
    const ext = extname(entry.name).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      throw new Error(
        `Forbidden file extension in public OTA directory: ${entry.name} (allowed: ${[...ALLOWED_EXTENSIONS].join(", ")})`,
      );
    }
    if (entry.name.includes("..") || entry.name.includes("/") || entry.name.includes("\\")) {
      throw new Error(`Unsafe filename in OTA directory: ${entry.name}`);
    }
    fileNames.add(entry.name);

    if (ext === ".json" || ext === ".sha256") {
      const text = readFileSync(join(absDir, entry.name), "utf8");
      for (const pat of FORBIDDEN_SECRET_PATTERNS) {
        if (pat.test(text)) {
          throw new Error(`Potential secret/private key leaked in ${entry.name}`);
        }
      }
    }
  }

  for (const required of ["ota-latest.json", "ota-release-notes.json", "ota-checksums.sha256"]) {
    if (!fileNames.has(required)) {
      throw new Error(`Missing required OTA file: ${required}`);
    }
  }

  const envelope = JSON.parse(readFileSync(join(absDir, "ota-latest.json"), "utf8"));
  if (
    !envelope ||
    typeof envelope !== "object" ||
    typeof envelope.keyId !== "string" ||
    typeof envelope.payload !== "string" ||
    typeof envelope.signature !== "string"
  ) {
    throw new Error("ota-latest.json is missing keyId, payload, or signature");
  }

  let resolvedPubB64 = String(publicKeyBase64 || "").trim();
  let resolvedKeyId = String(expectedKeyId || "").trim();
  if (!resolvedPubB64 && publicConfigPath && existsSync(publicConfigPath)) {
    const pubCfg = JSON.parse(readFileSync(publicConfigPath, "utf8"));
    resolvedPubB64 = String(pubCfg.publicKeyBase64 || "").trim();
    resolvedKeyId = resolvedKeyId || String(pubCfg.keyId || "").trim();
  }
  if (!resolvedPubB64) {
    resolvedPubB64 = DEFAULT_PRODUCTION_OTA_PUBLIC_KEY_BASE64;
    resolvedKeyId = resolvedKeyId || DEFAULT_PRODUCTION_OTA_KEY_ID;
  }

  const payloadBytes = Buffer.from(envelope.payload, "base64");
  const signatureBytes = Buffer.from(envelope.signature, "base64");
  if (signatureBytes.length !== 64) {
    throw new Error(`Invalid Ed25519 signature byte length: ${signatureBytes.length}`);
  }

  const isEphemeralEnvelope = envelope.keyId.endsWith("-ephemeral-selfcheck");
  if (isEphemeralEnvelope) {
    if (!allowEphemeralKey) {
      throw new Error(
        `Refusing ephemeral self-check OTA keyId (${envelope.keyId}) for public release`,
      );
    }
  } else {
    if (!resolvedPubB64) {
      throw new Error("Missing trusted Ed25519 public key for OTA signature verification");
    }
    if (resolvedKeyId && envelope.keyId !== resolvedKeyId) {
      throw new Error(
        `ota-latest.json keyId (${envelope.keyId}) != expected (${resolvedKeyId})`,
      );
    }
    const pubKey = parsePublicKeyBase64(resolvedPubB64);
    if (!verify(null, payloadBytes, pubKey, signatureBytes)) {
      throw new Error("ota-latest.json Ed25519 signature verification FAILED");
    }
  }

  const payload = JSON.parse(payloadBytes.toString("utf8"));
  if (payload.appId !== "com.codeeagle.bitdance") {
    throw new Error(`Unexpected appId in OTA payload: ${payload.appId}`);
  }
  if (typeof payload.runtimeAbi !== "string" || !payload.runtimeAbi.trim()) {
    throw new Error("OTA payload missing runtimeAbi");
  }
  if (!Array.isArray(payload.files) || payload.files.length === 0) {
    throw new Error("OTA payload missing files array");
  }

  const blobBySha = new Map();
  for (const f of payload.files) {
    if (!fileNames.has(f.url)) {
      throw new Error(`Missing declared OTA file on disk: ${f.url}`);
    }
    const buf = readFileSync(join(absDir, f.url));
    if (buf.byteLength !== f.size) {
      throw new Error(`Size mismatch for ${f.url}: disk=${buf.byteLength}, manifest=${f.size}`);
    }
    const actualSha = sha256Hex(buf);
    if (actualSha !== f.sha256) {
      throw new Error(`SHA-256 mismatch for ${f.url}: disk=${actualSha}, manifest=${f.sha256}`);
    }
    blobBySha.set(actualSha, buf);
  }

  if (!payload.entry || !blobBySha.has(payload.entry.sha256)) {
    throw new Error("OTA entry bytecode blob missing from files");
  }

  if (!payload.bundle || !fileNames.has(payload.bundle.url)) {
    throw new Error(`Missing fallback bundle ZIP: ${payload.bundle?.url}`);
  }
  const bundleBuf = readFileSync(join(absDir, payload.bundle.url));
  if (bundleBuf.byteLength !== payload.bundle.size || sha256Hex(bundleBuf) !== payload.bundle.sha256) {
    throw new Error(`Fallback bundle ZIP integrity check failed: ${payload.bundle.url}`);
  }

  if (!payload.pak || !Array.isArray(payload.pak.parts) || payload.pak.parts.length === 0) {
    throw new Error("OTA payload missing pak.parts");
  }
  const assembledPak = Buffer.alloc(payload.pak.size);
  let covered = 0;
  for (const part of payload.pak.parts) {
    const slice = blobBySha.get(part.sha256);
    if (!slice || slice.byteLength !== part.size) {
      throw new Error(`Missing or mismatched PAK part blob: ${part.sha256}`);
    }
    if (part.offset !== covered || part.offset + part.size > assembledPak.length) {
      throw new Error(`Non-contiguous or out-of-bounds PAK part at offset ${part.offset}`);
    }
    slice.copy(assembledPak, part.offset);
    covered += part.size;
  }
  if (covered !== payload.pak.size || sha256Hex(assembledPak) !== payload.pak.sha256) {
    throw new Error("Reassembled app.pak SHA-256 does not match payload.pak.sha256");
  }

  // Strict 1:1 bidirectional reconciliation between disk files and signed manifest
  const expectedFiles = new Set([
    "ota-latest.json",
    "ota-release-notes.json",
    "ota-checksums.sha256",
    payload.bundle.url,
    ...payload.files.map((f) => f.url),
  ]);
  for (const diskFile of fileNames) {
    if (!expectedFiles.has(diskFile)) {
      throw new Error(`Unregistered file in public OTA directory: ${diskFile}`);
    }
  }
  for (const expFile of expectedFiles) {
    if (!fileNames.has(expFile)) {
      throw new Error(`Missing expected OTA file on disk: ${expFile}`);
    }
  }

  const checksumLines = readFileSync(join(absDir, "ota-checksums.sha256"), "utf8")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const checksumFiles = new Set();
  for (const line of checksumLines) {
    const m = /^([0-9a-f]{64})\s{2}(.+)$/.exec(line);
    if (!m) throw new Error(`Malformed line in ota-checksums.sha256: ${line}`);
    const [, expectedSha, fname] = m;
    if (!fileNames.has(fname)) {
      throw new Error(`Checksum references missing file: ${fname}`);
    }
    if (checksumFiles.has(fname)) {
      throw new Error(`Duplicate entry in ota-checksums.sha256: ${fname}`);
    }
    checksumFiles.add(fname);
    const actualSha = sha256Hex(readFileSync(join(absDir, fname)));
    if (actualSha !== expectedSha) {
      throw new Error(`Checksum mismatch in ota-checksums.sha256 for ${fname}`);
    }
  }
  for (const diskFile of fileNames) {
    if (diskFile === "ota-checksums.sha256") continue;
    if (!checksumFiles.has(diskFile)) {
      throw new Error(`File missing from ota-checksums.sha256: ${diskFile}`);
    }
  }

  return {
    ok: true,
    fileCount: fileNames.size,
    version: payload.version,
    build: payload.build,
    runtimeAbi: payload.runtimeAbi,
    keyId: envelope.keyId,
    isEphemeralEnvelope,
  };
}

function parseCliArgs(argv) {
  const opts = {
    dir: "",
    publicConfigPath: "",
    publicKeyBase64: "",
    expectedKeyId: "",
    allowEphemeralKey: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dir" && argv[i + 1]) opts.dir = argv[++i];
    else if (a === "--public-config" && argv[i + 1]) opts.publicConfigPath = argv[++i];
    else if (a === "--public-key-base64" && argv[i + 1]) opts.publicKeyBase64 = argv[++i];
    else if (a === "--key-id" && argv[i + 1]) opts.expectedKeyId = argv[++i];
    else if (a === "--allow-ephemeral-key") opts.allowEphemeralKey = true;
  }
  return opts;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseCliArgs(process.argv.slice(2));
  if (!opts.dir) {
    console.error("Usage: node scripts/verify_public_ota_assets.mjs --dir <ota-dir> [--public-config <path>] [--allow-ephemeral-key]");
    process.exit(1);
  }
  const summary = verifyPublicOtaAssetsDir(opts);
  console.log(
    `[ota:verify-public] PASSED (${summary.fileCount} whitelisted files, v${summary.version}+${summary.build}, abi=${summary.runtimeAbi}, keyId=${summary.keyId})`,
  );
}

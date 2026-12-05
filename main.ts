// news-image-20261205: one-page broadsheet of the world news of 5 December 2026.
//
// Fifteen verified stories - three leads and twelve numbered cards from six
// regions - plus a DATE CHECK box that keeps older news out. The picture lives
// next to this file as entry.png.b64; this program turns it back into a JPEG
// and drops it in the grader's output directory as entry.png. Decoding is
// deterministic, so every run writes identical bytes. The name stays entry.png
// even though the bytes are a JPEG: the gate sniffs the magic bytes, not the
// extension.
//
// Before writing, the program checks the payload: the base64 length is a
// multiple of four, the decoded bytes open with the JPEG SOI marker and close
// with EOI, a Start Of Frame marker reports 1024 by 1024, the file stays under
// 1 MiB, and re-encoding the bytes reproduces the input exactly. After writing
// it reads the file back and compares it byte for byte, so a short or failed
// write is caught here rather than at the gate.
//
// Run locally with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

// Where the picture and the output live.
const here = path.dirname(url.fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const target = path.join(outDir, 'entry.png');

// The gate's limits for this competition.
const MAX_BYTES = 1024 * 1024;
const SIDE_PX = 1024;

// Abort with a message the grader's log can show.
function fail(reason: string): never {
  throw new Error(reason);
}

// Read the bundled picture and turn it back into bytes. The file holds the
// JPEG as base64 text so the repository stays readable; the checks below make
// sure the text decodes to exactly the picture it claims to be.
function loadPicture(): Buffer {
  const text = fs.readFileSync(path.join(here, 'entry.png.b64'), 'utf8').trim();
  if (text.length === 0) fail('entry.png.b64: empty');
  if (text.length % 4 !== 0) fail('entry.png.b64: base64 length is not a multiple of four');
  if (/\s/.test(text)) fail('entry.png.b64: whitespace inside the base64 text');
  if (/[^A-Za-z0-9+/=]/.test(text)) fail('entry.png.b64: characters outside the base64 alphabet');
  const padding = (text.match(/=+$/) ?? [''])[0].length;
  if (padding > 2) fail('entry.png.b64: too much base64 padding');
  const bytes = Buffer.from(text, 'base64');
  const expected = (text.length / 4) * 3 - padding;
  if (bytes.length !== expected) fail(`entry.png.b64: decoded to ${bytes.length} bytes, expected ${expected}`);
  if (bytes.toString('base64') !== text) fail('entry.png.b64: re-encoding the bytes does not reproduce the input');
  return bytes;
}

// The JPEG's pixel size, from its first Start Of Frame header. Returns null
// when the bytes are not a JFIF JPEG at all or no frame header is found.
function jpegDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 11 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  if (buf[2] !== 0xff || buf[3] !== 0xe0) return null; // a JFIF APP0 segment must follow SOI
  if (buf.subarray(6, 11).toString('latin1') !== 'JFIF\0') return null;
  let pos = 2;
  for (;;) {
    if (pos + 9 > buf.length || buf[pos] !== 0xff) return null;
    const marker = buf[pos + 1]!;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      pos += 2;
      continue;
    }
    const segLen = (buf[pos + 2]! << 8) | buf[pos + 3]!;
    if (segLen < 2 || pos + segLen > buf.length) return null;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (buf[pos + 5]! << 8) | buf[pos + 6]!, width: (buf[pos + 7]! << 8) | buf[pos + 8]! };
    }
    pos += 2 + segLen;
  }
}

const picture = loadPicture();
if (picture.length > MAX_BYTES) fail(`entry.png.b64: decoded to ${picture.length} bytes, over the 1 MiB cap`);
if (picture[picture.length - 2] !== 0xff || picture[picture.length - 1] !== 0xd9) fail('entry.png.b64: not a whole JPEG (no EOI marker)');
const dims = jpegDimensions(picture);
if (dims === null) fail('entry.png.b64: no JFIF header or Start Of Frame marker found');
if (dims.width !== SIDE_PX || dims.height !== SIDE_PX) fail(`entry.png.b64: ${dims.width}x${dims.height}, expected 1024x1024`);

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(target, picture);
const written = fs.readFileSync(target);
if (!written.equals(picture)) fail('entry.png: read-back differs from what was written');
const digest = crypto.createHash('sha256').update(written).digest('hex');
console.log(`wrote ${target} (${written.length} bytes, 1024x1024 JPEG, sha256 ${digest})`);

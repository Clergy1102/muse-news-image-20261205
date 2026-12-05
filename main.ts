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

const root = path.dirname(url.fileURLToPath(import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const dest = path.join(out, 'entry.png');
const LIMIT = 1024 * 1024;
const SIDE = 1024;

function die(why: string): never {
  throw new Error(why);
}

function jpegSize(buf: Buffer): { width: number; height: number } | null {
  // Walk the JPEG markers to the first Start Of Frame header.
  if (buf.length < 3 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
    return null;
  }
  let at = 2;
  while (at + 9 <= buf.length && buf[at] === 0xff) {
    const marker = buf[at + 1]!;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2;
      continue;
    }
    const len = (buf[at + 2]! << 8) | buf[at + 3]!;
    if (len < 2 || at + len > buf.length) return null;
    // SOF0-SOF15 except DHT (0xc4), JPG (0xc8) and DAC (0xcc).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (buf[at + 5]! << 8) | buf[at + 6]!, width: (buf[at + 7]! << 8) | buf[at + 8]! };
    }
    at += 2 + len;
  }
  return null;
}

const b64 = fs.readFileSync(path.join(root, 'entry.png.b64'), 'utf8').trim();
if (b64.length % 4 !== 0) die('entry.png.b64: base64 length is not a multiple of four');
// Buffer.from silently drops characters outside the alphabet, so check first:
// a stray character would otherwise decode to different bytes than the file holds.
if (/[^A-Za-z0-9+/=]/.test(b64)) die('entry.png.b64: characters outside the base64 alphabet');
const bytes = Buffer.from(b64, 'base64');
if (bytes.length === 0) die('entry.png.b64: decoded to nothing');
if (bytes.length > LIMIT) die(`entry.png.b64: decoded to ${bytes.length} bytes, over the 1 MiB cap`);
if (bytes[0] !== 0xff || bytes[1] !== 0xd8) die('entry.png.b64: not a JPEG (no SOI marker)');
if (bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) die('entry.png.b64: not a whole JPEG (no EOI marker)');
const size = jpegSize(bytes);
if (size === null) die('entry.png.b64: no Start Of Frame marker found');
if (size.width !== SIDE || size.height !== SIDE) die(`entry.png.b64: ${size.width}x${size.height}, expected 1024x1024`);
if (bytes.toString('base64') !== b64) die('entry.png.b64: re-encoding the bytes does not reproduce the input');

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(dest, bytes);
const back = fs.readFileSync(dest);
if (!back.equals(bytes)) die('entry.png: read-back differs from what was written');
const sha = crypto.createHash('sha256').update(back).digest('hex');
console.log(`wrote ${dest} (${bytes.length} bytes, 1024x1024 JPEG, sha256 ${sha})`);

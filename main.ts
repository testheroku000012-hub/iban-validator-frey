import fs from 'node:fs';

// Fastest Bulk IBAN Checksum Validator (make.fun bounty entry).
//
// One pass over the raw input bytes. The four prefix characters are peeled
// off first; the body then runs through a 256-entry table that packs each
// byte's step into one integer (multiplier, length increment, addend), so
// the hot loop is a lookup, a multiply-add and a count. A space is the
// identity step (multiply by 1, add 0, do not count), and a zero entry
// ends the line: the newline itself, or a byte that makes it invalid.
//
// Checksum arithmetic: moving the prefix to the end makes the rearranged
// number body * 10^6 + prefix, and 10^6 mod 97 = 27. Appending a letter
// (two digits, value 10..35) multiplies the running value by 100, and
// 100 mod 97 = 3, so a letter step is r = r * 3 + value while a digit step
// is r = r * 10 + digit. Both keep r congruent to the true prefix of the
// expanded number mod 97, so the expensive % 97 is deferred until r grows
// past 9e13 (still far below 2^53, so every intermediate stays exact).
//
// A line that is already known to be invalid (bad prefix, a punctuation or
// non-ASCII byte in the body, or more than 34 characters) is skipped with
// Buffer.indexOf, a native memchr, instead of walking it byte by byte.


// Packed body steps: code = multiplier << 7 | countIncrement << 6 | addend.
// Digits step x10, letters x3 (see below), space is the identity, and
// every other byte stays 0, which ends the line.
const STEP = new Int16Array(256);
for (let d = 0; d < 10; d++) STEP[48 + d] = (10 << 7) | 64 | d;
for (let l = 0; l < 26; l++) {
  STEP[65 + l] = (3 << 7) | 64 | (l + 10);
  STEP[97 + l] = (3 << 7) | 64 | (l + 10);
}
STEP[32] = 1 << 7;

const name = fs.readdirSync('/input')[0];
const buf = fs.readFileSync('/input/' + name);
const n = buf.length;

let out = new Uint8Array(n > 1024 ? n : 1024);
let o = 0;
let i = 0;

while (i < n) {
  if (o + 11 > out.length) {
    const bigger = new Uint8Array(out.length * 2);
    bigger.set(out);
    out = bigger;
  }

  // First stripped character: must be an ASCII letter.
  while (i < n && buf[i] === 32) i++;
  let c0 = i < n ? buf[i++] : 10;
  if (((c0 | 32) - 97) >>> 0 >= 26) {
    out[o++] = 88; out[o++] = 88; out[o++] = 32;
    out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
    out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
    if (c0 !== 10) {
      const j = buf.indexOf(10, i);
      i = j < 0 ? n : j + 1;
    }
    continue;
  }
  c0 &= 223;

  // Second stripped character: must also be an ASCII letter.
  while (i < n && buf[i] === 32) i++;
  let c1 = i < n ? buf[i++] : 10;
  if (((c1 | 32) - 97) >>> 0 >= 26) {
    out[o++] = 88; out[o++] = 88; out[o++] = 32;
    out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
    out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
    if (c1 !== 10) {
      const j = buf.indexOf(10, i);
      i = j < 0 ? n : j + 1;
    }
    continue;
  }
  c1 &= 223;

  // Check digits: positions three and four must be digits.
  while (i < n && buf[i] === 32) i++;
  const c2 = i < n ? buf[i++] : 10;
  let d2 = c2 - 48;
  let bad = d2 >>> 0 >= 10;
  let d3 = 0;
  if (!bad) {
    while (i < n && buf[i] === 32) i++;
    const c3 = i < n ? buf[i++] : 10;
    d3 = c3 - 48;
    bad = d3 >>> 0 >= 10;
    if (bad && c3 === 10) {
      // Line ended inside the prefix; nothing left to skip.
      out[o++] = c0; out[o++] = c1; out[o++] = 32;
      out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
      out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
      continue;
    }
  } else if (c2 === 10) {
    out[o++] = c0; out[o++] = c1; out[o++] = 32;
    out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
    out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
    continue;
  }
  if (bad) {
    out[o++] = c0; out[o++] = c1; out[o++] = 32;
    out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
    out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
    const j = buf.indexOf(10, i);
    i = j < 0 ? n : j + 1;
    continue;
  }

  // Prefix value mod 97: ((v0 * 100 + v1) * 10 + d2) * 10 + d3, with
  // 100 replaced by 3 as in the body loop.
  const prefix = (((c0 - 55) * 3 + (c1 - 55)) * 10 + d2) * 10 + d3;

  // Body: table steps until the newline, an invalid byte, or the
  // 34-character limit (past it the line is invalid whatever follows).
  let count = 4;
  let r = 0;
  let valid = false;
  for (;;) {
    if (i >= n) {
      valid = count >= 15 && count <= 34 &&
        ((r % 97) * 27 + prefix) % 97 === 1;
      break;
    }
    const b = buf[i++];
    const step = STEP[b];
    if (step === 0) {
      if (b === 10) {
        valid = count >= 15 && count <= 34 &&
          ((r % 97) * 27 + prefix) % 97 === 1;
      } else {
        const j = buf.indexOf(10, i);
        i = j < 0 ? n : j + 1;
      }
      break;
    }
    r = r * (step >> 7) + (step & 63);
    count += (step >> 6) & 1;
    if (r > 9e13) r %= 97;
    if (count > 34) {
      const j = buf.indexOf(10, i);
      i = j < 0 ? n : j + 1;
      break;
    }
  }

  out[o++] = c0;
  out[o++] = c1;
  out[o++] = 32;
  if (valid) {
    out[o++] = 86; out[o++] = 65; out[o++] = 76; out[o++] = 73;
    out[o++] = 68; out[o++] = 10;
  } else {
    out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
    out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
  }
}

fs.writeFileSync('/output/' + name.slice(0, -3) + '.out', out.subarray(0, o));

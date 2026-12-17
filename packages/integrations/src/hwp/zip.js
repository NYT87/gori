// A minimal ZIP reader on Web APIs: central directory with bounds checks, stored and deflated entries only, and a hard cap on the
// bytes that come out of the inflater (declared sizes are never trusted).
export class DocError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

// Unpacked XML needs several times its size in memory while it is read, and a Worker has 128 MB.
export const MAX_UNPACKED = 16 * 1024 * 1024;
const MAX_ENTRIES = 5000;
const SLICE = 8192; // output of one slice is at most about 1000 times this

// Returns { entries: Map(name -> entry), bytes }; throws DocError.
export function openZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at) => view.getUint16(at, true);
  const u32 = (at) => view.getUint32(at, true);
  const bad = () => new DocError('invalid_document');
  if (bytes.length < 22) throw bad();
  let end = -1;
  for (
    let at = bytes.length - 22;
    at >= Math.max(0, bytes.length - 65557);
    at--
  )
    if (u32(at) === 0x06054b50 && at + 22 + u16(at + 20) <= bytes.length) {
      end = at;
      break;
    }
  if (end < 0) throw bad();
  if (end >= 20 && u32(end - 20) === 0x07064b50)
    throw new DocError('unsupported_format'); // zip64
  const total = u16(end + 10);
  const dirSize = u32(end + 12);
  const dirAt = u32(end + 16);
  if (total === 0xffff || dirSize === 0xffffffff || dirAt === 0xffffffff)
    throw new DocError('unsupported_format');
  if (total > MAX_ENTRIES || dirAt + dirSize > end) throw bad();
  const entries = new Map();
  const names = new TextDecoder();
  let at = dirAt;
  for (let i = 0; i < total; i++) {
    if (at + 46 > end || u32(at) !== 0x02014b50) throw bad();
    const flags = u16(at + 8);
    const nameEnd = at + 46 + u16(at + 28);
    const next = nameEnd + u16(at + 30) + u16(at + 32);
    if (next > end) throw bad();
    if (flags & 0x41) throw new DocError('document_encrypted');
    const name = names.decode(bytes.subarray(at + 46, nameEnd));
    entries.set(name, {
      crc: u32(at + 16),
      method: u16(at + 10),
      size: u32(at + 20),
      offset: u32(at + 42),
    });
    at = next;
  }
  return { entries, bytes, view, budget: { left: MAX_UNPACKED } };
}

// Unpacks one entry, charging its output to the shared budget; throws DocError.
async function unpack(zip, entry) {
  const { bytes, view, budget } = zip;
  const { method, size, offset } = entry;
  if (method !== 0 && method !== 8) throw new DocError('unsupported_format');
  if (size === 0xffffffff) throw new DocError('unsupported_format');
  if (offset + 30 > bytes.length || view.getUint32(offset, true) !== 0x04034b50)
    throw new DocError('invalid_document');
  const start =
    offset +
    30 +
    view.getUint16(offset + 26, true) +
    view.getUint16(offset + 28, true);
  if (start + size > bytes.length) throw new DocError('invalid_document');
  const data = bytes.subarray(start, start + size);
  if (method === 0) {
    if (size > budget.left) throw new DocError('file_too_large');
    budget.left -= size;
    return data;
  }
  // DecompressionStream buffers what it produces without backpressure (workerd), and a deflate stream can grow 1000-fold: feed
  // it in small slices and stop at the first one that carries the total over the budget.
  const chunks = [];
  let length = 0;
  let over = false;
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const pump = (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      length += value.byteLength;
      if (length > budget.left) {
        over = true;
        return;
      }
      chunks.push(value);
    }
  })();
  pump.catch(() => {});
  let failed = false;
  try {
    for (let at = 0; at < data.length && !over; at += SLICE) {
      // the race: once the reader gives up, a write held back by backpressure would never settle
      await Promise.race([writer.write(data.subarray(at, at + SLICE)), pump]);
      // workerd hands the output over only after a macrotask: without this pause a bomb inflates in full before the first read
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (!over) await Promise.race([writer.close(), pump]);
    await pump;
  } catch {
    failed = true;
  }
  writer.abort().catch(() => {});
  reader.cancel().catch(() => {});
  if (over) throw new DocError('file_too_large');
  if (failed) throw new DocError('invalid_document');
  budget.left -= length;
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(data) {
  let crc = -1;
  for (let i = 0; i < data.length; i++)
    crc = CRC[(crc ^ data[i]) & 255] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

// The entry's bytes, checked against the CRC-32 in the directory: a corrupt payload is refused.
export async function readEntry(zip, entry) {
  const data = await unpack(zip, entry);
  if (crc32(data) !== entry.crc) throw new DocError('invalid_document');
  return data;
}

// 'zip' (a full local-header or empty-archive signature), 'cfb' (an HWP 5 compound file) or null.
export function fileKind(bytes) {
  const head = Array.from(bytes.subarray(0, 8), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
  if (head === 'd0cf11e0a1b11ae1') return 'cfb';
  return head.startsWith('504b0304') || head.startsWith('504b0506')
    ? 'zip'
    : null;
}

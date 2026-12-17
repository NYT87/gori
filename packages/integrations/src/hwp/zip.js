// A minimal ZIP reader on Web APIs: central directory with bounds checks, stored and deflated entries only, and a hard cap on the
// bytes that come out of the inflater (declared sizes are never trusted).
export class DocError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

export const MAX_UNPACKED = 32 * 1024 * 1024;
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
      name,
      method: u16(at + 10),
      size: u32(at + 20),
      offset: u32(at + 42),
    });
    at = next;
  }
  return { entries, bytes, view, budget: { left: MAX_UNPACKED } };
}

// Unpacks one entry, charging its output to the shared budget; throws DocError.
export async function readEntry(zip, entry) {
  const { bytes, view, budget } = zip;
  const { method, size, offset } = entry;
  if (method !== 0 && method !== 8) throw new DocError('unsupported_format');
  if (size === 0xffffffff) throw new DocError('unsupported_format');
  if (offset + 30 > bytes.length || view.getUint32(offset, true) !== 0x04034b50)
    throw new DocError('invalid_document');
  const nameLength = view.getUint16(offset + 26, true);
  const start = offset + 30 + nameLength + view.getUint16(offset + 28, true);
  // A local header that names another file than the directory does is a crafted archive.
  if (
    start + size > bytes.length ||
    new TextDecoder().decode(
      bytes.subarray(offset + 30, offset + 30 + nameLength),
    ) !== entry.name
  )
    throw new DocError('invalid_document');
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

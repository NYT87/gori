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
    entries.set(names.decode(bytes.subarray(at + 46, nameEnd)), {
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
  const chunks = [];
  let length = 0;
  const reader = new Blob([data])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > budget.left) throw new DocError('file_too_large');
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error instanceof DocError ? error : new DocError('invalid_document');
  }
  budget.left -= length;
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

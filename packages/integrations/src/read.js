// Reads a response body up to `maxBytes` (Web APIs only). Returns the bytes, or null once the reply is larger, after cancelling the read.
export async function readCapped(response, maxBytes) {
  // A reply with no body (a 204) reads as empty, as response.text() would.
  if (!response.body) return new ArrayBuffer(0);
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return new Blob(chunks).arrayBuffer();
}

// The same as text, for a provider reply; null when over the cap.
export async function readCappedText(response, maxBytes) {
  const bytes = await readCapped(response, maxBytes);
  return bytes && new TextDecoder().decode(bytes);
}

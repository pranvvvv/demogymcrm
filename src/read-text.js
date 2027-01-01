/** The body as text, or null once it passes `max` bytes. It stops reading there, so a huge upload cannot use up the Worker's memory. */
export async function readText(request, max) {
  if (Number(request.headers.get('content-length')) > max) return null;
  if (!request.body) return '';
  const reader = request.body.getReader(), dec = new TextDecoder();
  let text = '', size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + dec.decode();
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => {}); return null; }
    text += dec.decode(value, { stream: true });
  }
}

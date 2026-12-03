// Handles UTF-8 characters and CRLF delimiters split across arbitrary network chunks.
export async function* readEvents(body: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let buffered = '',
    event = '',
    data: string[] = [],
    size = 0;
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    while (true) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      signal.throwIfAborted();
      buffered += decoder.decode(chunk.value, { stream: !chunk.done });
      let match;
      while ((match = /\r\n|\r|\n/.exec(buffered))) {
        signal.throwIfAborted();
        if (!chunk.done && match[0] === '\r' && match.index + 1 === buffered.length) break;
        const line = buffered.slice(0, match.index);
        buffered = buffered.slice(match.index + match[0].length);
        size += line.length;
        if (size > 2000000) throw new Error('事件内容过长。');
        if (!line) {
          if (data.length) yield { event: event || 'message', data: data.join('\n') };
          data = [];
          event = '';
          size = 0;
        } else {
          const colon = line.indexOf(':');
          const field = colon < 0 ? line : line.slice(0, colon);
          const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
          if (field === 'event') event = value;
          if (field === 'data') data.push(value);
        }
      }
      if (buffered.length > 2000000) throw new Error('事件内容过长。');
      if (chunk.done) break;
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

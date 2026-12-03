import { afterEach, expect, it, vi } from 'vitest';
import { streamAgentChat } from './agentClient';
const input = {
  scopeDay: '2026-12-01',
  clientTime: '2026-12-01T12:00:00+08:00',
  messages: [{ role: 'user' as const, content: '今天的安排' }],
  cards: [],
  presets: [],
};
afterEach(() => vi.unstubAllGlobals());
it('多字节字符和换行可跨分片；done 前实时展示文字', async () => {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(stream, { headers: { 'content-type': 'text/event-stream' } })),
  );
  const push = (frame: string) => {
    for (const byte of new TextEncoder().encode(frame)) controller.enqueue(Uint8Array.of(byte));
  };
  const delta = vi.fn(),
    status = vi.fn();
  const task = streamAgentChat(input, 'account', { delta, status }, new AbortController().signal);
  push('event: status\r\ndata: {"text":"查卡"}\r\n\r\nevent: delta\r\ndata: {"text":"早安"}\r\n\r\n');
  await vi.waitFor(() => expect(delta).toHaveBeenCalledWith('早安'));
  expect(status).toHaveBeenCalledWith('查卡');
  push('event: done\ndata: {"reply":"早安","proposals":[],"toolTrace":[]}\n\n');
  await expect(task).resolves.toMatchObject({ reply: '早安' });
});
it('停止时关闭读端，不接收后续提案', async () => {
  const cancelled = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(new TextEncoder().encode('event: status\ndata: {"text":"处理中"}\n\n'));
    },
    cancel: cancelled,
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(body, { headers: { 'content-type': 'text/event-stream' } })),
  );
  const controller = new AbortController();
  await expect(
    streamAgentChat(
      input,
      'account',
      { delta: vi.fn(), status: () => controller.abort() },
      controller.signal,
    ),
  ).rejects.toThrow();
  expect(cancelled).toHaveBeenCalled();
});

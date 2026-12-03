import { z } from 'zod';
import { readEvents } from '../../src/lib/eventStream';

const delta = z.object({
  content: z.string().nullish(),
  tool_calls: z
    .array(
      z.object({
        index: z.number().int().min(0).max(9),
        id: z.string().optional(),
        function: z.object({ name: z.string().optional(), arguments: z.string().optional() }).optional(),
      }),
    )
    .nullish(),
});
const chunkSchema = z.object({
  choices: z.array(
    z.object({ index: z.number().int().optional(), delta, finish_reason: z.string().nullish() }),
  ),
  usage: z.object({ total_tokens: z.number().int().nonnegative() }).nullish(),
});
export async function readModelStream(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  onText: (text: string) => Promise<void>,
) {
  let content = '',
    completed = false,
    usage;
  const calls = new Map<
    number,
    { id: string; type: 'function'; function: { name: string; arguments: string } }
  >();
  for await (const frame of readEvents(body, signal)) {
    if (frame.data === '[DONE]') {
      completed = true;
      break;
    }
    const chunk = chunkSchema.parse(JSON.parse(frame.data));
    usage = chunk.usage ?? usage;
    const choice = chunk.choices.find((item) => (item.index ?? 0) === 0);
    if (!choice) continue;
    if (choice.finish_reason) completed = true;
    for (const part of choice.delta.tool_calls ?? []) {
      const call = calls.get(part.index) ?? {
        id: '',
        type: 'function',
        function: { name: '', arguments: '' },
      };
      call.id += part.id ?? '';
      call.function.name += part.function?.name ?? '';
      call.function.arguments += part.function?.arguments ?? '';
      if (call.function.arguments.length > 100000 || call.id.length > 512 || call.function.name.length > 128)
        throw new Error('工具参数过长。');
      calls.set(part.index, call);
    }
    const text = choice.delta.content;
    if (text) {
      if (content.length + text.length > 16000) throw new Error('回复过长。');
      content += text;
      await onText(text);
    }
  }
  if (!completed || (!calls.size && !content)) throw new Error('模型回复中断。');
  return {
    usage,
    choices: [
      {
        message: {
          role: 'assistant',
          content,
          tool_calls: [...calls].sort(([a], [b]) => a - b).map(([, call]) => call),
        },
      },
    ],
  };
}

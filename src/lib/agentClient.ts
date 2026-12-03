import {
  AgentChatRequestSchema,
  AgentChatResponseSchema,
  AgentStatusSchema,
  type AgentChatRequest,
} from '@/domain/agent/schemas';
import { z } from 'zod';
import { ErrorSchema } from '@/domain/sync';
import { readEvents } from './eventStream';
import { call } from './syncClient';

const textFrame = z.strictObject({ text: z.string().max(16000) });
export async function streamAgentChat(
  input: AgentChatRequest,
  account: string,
  callbacks: { status(text: string): void; delta(text: string): void },
  signal: AbortSignal,
) {
  const request = AgentChatRequestSchema.safeParse(input);
  if (!request.success) throw new Error('请检查本轮输入。');
  const combined = AbortSignal.any([signal, AbortSignal.timeout(120000)]);
  const response = await fetch((process.env.NEXT_PUBLIC_SYNC_ORIGIN ?? '') + '/api/agent/chat/stream', {
    method: 'POST',
    signal: combined,
    credentials: 'include',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      'X-Dayfolio-Account': account,
    },
    body: JSON.stringify(request.data),
  });
  if ([404, 405].includes(response.status)) return sendAgentChat(input, account, combined);
  if (!response.ok) {
    const err = ErrorSchema.safeParse(await response.json().catch(() => null));
    throw new Error(err.success ? err.data.error : '暂时无法连接智能助手。');
  }
  if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream'))
    throw new Error('云端未返回对话流。');
  for await (const frame of readEvents(response.body, combined)) {
    let payload: unknown;
    try {
      payload = JSON.parse(frame.data);
    } catch {
      throw new Error('云端回复格式有误，请稍后重试。');
    }
    if (frame.event === 'done') {
      const result = AgentChatResponseSchema.safeParse(payload);
      if (!result.success) throw new Error('回复中的提案格式有误，请重试。');
      return result.data;
    }
    if (frame.event === 'error')
      throw new Error(ErrorSchema.safeParse(payload).data?.error ?? '本轮对话未完成。');
    if (frame.event === 'delta' || frame.event === 'status') {
      const update = textFrame.safeParse(payload);
      if (!update.success) throw new Error('云端回复格式有误，请重试。');
      callbacks[frame.event](update.data.text);
    }
  }
  throw new Error('对话已中断，可重新发送。');
}
export function getAgentStatus(account: string, signal: AbortSignal) {
  return call('agent/status', AgentStatusSchema, undefined, account, signal);
}
export function sendAgentChat(input: AgentChatRequest, account: string, signal: AbortSignal) {
  const parsed = AgentChatRequestSchema.safeParse(input);
  if (!parsed.success) throw new Error('本轮内容过长或格式有误，请检查后重试。');
  return call('agent/chat', AgentChatResponseSchema, parsed.data, account, signal, 120000);
}

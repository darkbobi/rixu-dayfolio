import { expect, it } from 'vitest';
import { InboxCaptureRequestSchema, InboxCaptureResponseSchema } from './inbox';
it('收件文本、时区、日期与外部字段都需有效', () => {
  expect(InboxCaptureRequestSchema.parse({ text: ' 拿快递 ' })).toEqual({ text: '拿快递' });
  for (const patch of [
    { text: ' ' },
    { text: '长'.repeat(2001) },
    { timezone: '未知' },
    { defaultDay: '2026-02-30' },
    { user_id: 'x' },
  ])
    expect(InboxCaptureRequestSchema.safeParse({ text: '收件', ...patch }).success).toBe(false);
  expect(InboxCaptureResponseSchema.safeParse({ message: '成功', cards: [] }).success).toBe(false);
});

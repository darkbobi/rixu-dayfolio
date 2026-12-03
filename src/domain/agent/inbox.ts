import { z } from 'zod';
import { ReviewSettingsSchema } from './reviews';
import { TaskCardSchema } from '../schemas';
export const InboxCaptureRequestSchema = z.strictObject({
  text: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .refine(
      (text) => !text.includes(String.fromCharCode(0)) && !/[\uD800-\uDFFF]/u.test(text),
      '请使用有效的文本字符',
    ),
  timezone: ReviewSettingsSchema.shape.timezone.removeDefault().optional(),
  defaultDay: z.iso.date().optional(),
});
export const InboxCaptureResponseSchema = z.strictObject({
  cards: z.array(TaskCardSchema.pick({ id: true, title: true, start: true, deadline: true }).strict()).min(1),
  message: z.string().min(1),
});
export const InboxTokenSchema = z.string().regex(/^rx_inbox_[A-Za-z0-9_-]{43}$/);
export const InboxTokenStatusSchema = z.strictObject({
  generated: z.boolean(),
  createdAt: z.iso.datetime().nullable(),
  lastUsedAt: z.iso.datetime().nullable(),
});
export const RotatedTokenSchema = InboxTokenStatusSchema.extend({ token: InboxTokenSchema });

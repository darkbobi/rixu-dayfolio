import { z } from 'zod';
import {
  WebhookTestSchema,
  DeletedReviewSchema,
  GenerateReviewSchema,
  ReviewListSchema,
  ReviewRecordSchema,
  ReviewSettingsSchema,
  type ReviewKind,
  type ReviewSettings,
} from '@/domain/agent/reviews';
import { call } from './syncClient';

export function testWebhook(account:string) {
  return call('reviews/webhook/test',WebhookTestSchema,{},account);
}
export function listReviews(account: string, signal?: AbortSignal) {
  return call('reviews', ReviewListSchema, undefined, account, signal);
}
export function generateReview(account: string, kind: ReviewKind, date?: string, signal?: AbortSignal) {
  const input = GenerateReviewSchema.safeParse({ kind, date });
  if (!input.success) throw new Error('请选择有效的复盘日期。');
  return call('reviews/generate', ReviewRecordSchema, input.data, account, signal, 615000);
}
export function deleteReview(account: string, id: string) {
  if (!z.uuid().safeParse(id).success) throw new Error('复盘标识有误。');
  return call('reviews/' + id, DeletedReviewSchema, undefined, account, undefined, undefined, 'DELETE');
}
export function getReviewSettings(account: string, signal?: AbortSignal) {
  return call('reviews/settings', ReviewSettingsSchema, undefined, account, signal);
}
export function saveReviewSettings(account: string, settings: ReviewSettings) {
  const parsed = ReviewSettingsSchema.safeParse(settings);
  if (!parsed.success) throw new Error('请检查时区、复盘时刻与 HTTPS 推送地址。');
  return call('reviews/settings', ReviewSettingsSchema, parsed.data, account, undefined, undefined, 'PUT');
}

import { z } from 'zod';
import {
  CredentialsSchema,
  RegistrationSchema,
  SessionSchema,
  SyncRequestSchema,
  SyncResponseSchema,
  ErrorSchema,
  type SyncRequest,
} from '../domain/sync';

export async function call<T>(path: string, schema: z.ZodType<T>, body?: unknown, account?: string, signal?: AbortSignal, timeout = 15000, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeout);
  try {
    const response = await fetch((process.env.NEXT_PUBLIC_SYNC_ORIGIN ?? '') + '/api/' + path, {
      method,
      credentials: 'include',
      cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, abort.signal]) : abort.signal,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(account ? { 'X-Dayfolio-Account': account } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const error = ErrorSchema.safeParse(json);
      throw new Error(error.success ? error.data.error : '云端服务暂时不可用。');
    }
    const result = schema.safeParse(json);
    if (!result.success) throw new Error('云端数据格式有误，请稍后重试。');
    return result.data;
  } catch (error) {
    if (abort.signal.aborted || error instanceof TypeError)
      throw new Error('连接云端失败，请检查网络后重试。');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
export const syncClient = {
  me: () => call('auth/me', SessionSchema),
  logout: () => call('auth/logout', SessionSchema, {}),
  authenticate: (
    mode: 'login' | 'register',
    fields: { username: string; password: string; inviteCode: string },
  ) => {
    const parsed = (mode === 'register' ? RegistrationSchema : CredentialsSchema).safeParse(fields);
    if (!parsed.success) throw new Error('请检查账号与密码，注册密码至少八个字符。');
    return call('auth/' + mode, SessionSchema, parsed.data);
  },
  sync: (account: string, input: SyncRequest) =>
    call('sync', SyncResponseSchema, SyncRequestSchema.parse(input), account),
};

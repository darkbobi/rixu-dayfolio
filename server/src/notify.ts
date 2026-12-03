import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { request } from 'node:https';
import { z } from 'zod';
import { WebhookUrlSchema, type ReviewRecord, type ReviewSettings } from '../../src/domain/agent/reviews';

type Lookup = (host: string) => Promise<readonly { address: string; family: number }[]>;
const resolveAll: Lookup = (host) => lookup(host, { all: true, verbatim: true });
const blocked = new BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  blocked.addSubnet(address, bits, 'ipv4');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
for (const [address, bits] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const)
  blocked.addSubnet(address, bits, 'ipv6');
const unsafe = () => new Error('请使用可从公网访问的 HTTPS 推送地址。');
export async function assertSafeWebhookUrl(raw: string, lookupFn: Lookup = resolveAll) {
  const parsed = WebhookUrlSchema.safeParse(raw);
  if (!parsed.success) throw unsafe();
  const url = new URL(parsed.data);
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) throw unsafe();
  const family = isIP(host);
  async function resolveHost() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        lookupFn(host),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('推送地址解析超时。')), 10000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  const addresses = family ? [{ address: host, family }] : await resolveHost();
  if (!addresses.length) throw unsafe();
  for (const { address, family } of addresses) {
    if (isIP(address) !== family || (family !== 4 && family !== 6)) throw unsafe();
    if (family === 6 && !globalV6.check(address, 'ipv6')) throw unsafe();
    if (blocked.check(address, family === 4 ? 'ipv4' : 'ipv6')) throw unsafe();
  }
  const first = addresses[0];
  if (!first) throw unsafe();
  return { url, host, address: first.address };
}
// Keep text notifications compact even when the stored review contains long paragraphs.
function excerpt(text: string, limit: number) {
  const chars = Array.from(text);
  return chars.length > limit ? chars.slice(0, limit - 1).join('') + '…' : text;
}
export function webhookPayload(provider: ReviewSettings['webhookProvider'], review?: ReviewRecord) {
  const text = review
    ? [
        review.content.title,
        review.periodStart + ' 至 ' + review.periodEnd,
        '完成率 ' +
          review.content.metrics.completionRate +
          '% · 顺延 ' +
          review.content.metrics.postponedCount +
          ' 次',
        ...review.content.summary.map((item) => excerpt(item, 62)),
        ...review.content.highlights.map((item) => '亮点 · ' + excerpt(item, 25)),
      ].join('\n')
    : '日序复盘推送已连通。';
  switch (provider) {
    case 'feishu':
      return { msg_type: 'text', content: { text } };
    case 'wecom':
    case 'dingtalk':
      return { msgtype: 'text', text: { content: text } };
    case 'generic':
      return review
        ? { app: 'rixu-dayfolio', type: 'review', review }
        : { app: 'rixu-dayfolio', type: 'test', text };
  }
}
export async function sendWebhook(settings: ReviewSettings, review?: ReviewRecord) {
  const signal = AbortSignal.timeout(10000);
  const target = await assertSafeWebhookUrl(settings.webhookUrl);
  signal.throwIfAborted();
  const body = JSON.stringify(webhookPayload(settings.webhookProvider, review));
  await new Promise<void>((resolve, reject) => {
    // Connect to the checked address, retain the original TLS identity and Host, never follow redirects.
    const req = request(
      {
        hostname: target.address,
        servername: isIP(target.host) ? undefined : target.host,
        agent: false,
        rejectUnauthorized: true,
        port: target.url.port || 443,
        path: target.url.pathname + target.url.search,
        method: 'POST',
        signal,
        headers: {
          Host: target.url.host,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('error', reject);
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > 65536) req.destroy(new Error('推送响应过长。'));
          else chunks.push(chunk);
        });
        res.on('end', () => {
          try {
            if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) throw new Error();
            if (settings.webhookProvider !== 'generic') {
              const result = z
                .object({
                  code: z.number().optional(),
                  StatusCode: z.number().optional(),
                  errcode: z.number().optional(),
                })
                .parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
              if ((result.code ?? result.StatusCode ?? result.errcode) !== 0) throw new Error();
            }
            resolve();
          } catch {
            reject(new Error('推送平台未确认接收。'));
          }
        });
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

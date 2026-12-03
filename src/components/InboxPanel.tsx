import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { InboxTokenStatusSchema, RotatedTokenSchema } from '@/domain/agent/inbox';
import { Icon } from './Icons';
import { PanelEmpty } from './PanelEmpty';
import { call } from '@/lib/syncClient';

export function InboxPanel({
  account,
  online,
}: {
  account: string | null;
  online: boolean;
}) {
  const [status, setStatus] = useState<z.infer<typeof InboxTokenStatusSchema> | null>(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!account || !online) return;
    const controller = new AbortController();
    void call('inbox/token', InboxTokenStatusSchema, undefined, account, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setStatus(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setNotice('读取令牌状态失败，请重新打开收件箱。');
      });
    return () => controller.abort();
  }, [account, online]);
  const endpoint =
    (process.env.NEXT_PUBLIC_SYNC_ORIGIN || window.location.origin).replace(/\/$/, '') + '/api/inbox';
  const command = (auth: string) =>
    `curl -X POST '${endpoint}' -H "Authorization: Bearer ${auth}" -H 'Content-Type: application/json' --data '{"text":"下班时拿快递"}'`;
  async function copy(field: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      clearTimeout(timer.current);
      setCopied(field);
      timer.current = setTimeout(() => setCopied(''), 1500);
    } catch {
      setNotice('请选中内容后复制。');
    }
  }
  async function change(revoke: boolean) {
    if (!account || busy || !status) return;
    if (
      status.generated &&
      !window.confirm(
        revoke
          ? '吊销后，已配置的快捷指令将停止收件。继续吗？'
          : '重置后，已有快捷指令需要更换令牌。继续吗？',
      )
    )
      return;
    setBusy(true);
    try {
      if (revoke) {
        setStatus(
          await call(
            'inbox/token',
            InboxTokenStatusSchema,
            undefined,
            account,
            undefined,
            undefined,
            'DELETE',
          ),
        );
        setToken('');
        setNotice('已吊销令牌。');
      } else {
        const result = await call('inbox/token/rotate', RotatedTokenSchema, {}, account);
        setStatus(result);
        setToken(result.token);
        setNotice('请现在复制令牌，离开面板后无法再次查看。');
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '未能更新令牌。');
    } finally {
      setBusy(false);
    }
  }
  function copyButton(field: string, text: string, label: string) {
    const done = copied === field;
    return <button type="button" className="copy-button" data-copied={done}
      aria-live="polite" onClick={() => void copy(field, text)}>
      {done ? <>已复制<Icon name="check" /></> : <><Icon name="cycle" />{label}</>}
    </button>;
  }

  return (
    <section className="form-body inbox-panel" aria-label="快捷收件箱">
      {!account || !online ? (
        <PanelEmpty icon="drive" title="快捷收件箱">登录云同步并联网后即可配置快捷收件箱。</PanelEmpty>
      ) : (
        <>
          <div className="inbox-block">
            <div className="panel-toolbar">
              <label htmlFor="inbox-url">收件接口</label>{copyButton('url', endpoint, '复制接口地址')}
            </div>
            <textarea id="inbox-url" readOnly rows={1} value={endpoint} />
          </div>
          <div className="inbox-block">
            <h3>收件令牌</h3>
            <p>
              {status ? (status.generated ? '收件箱令牌已启用。' : '尚未生成令牌。') : '正在读取令牌状态…'}
              {status?.lastUsedAt &&
                ' 最近使用于 ' + new Date(status.lastUsedAt).toLocaleString('zh-CN') + '。'}
            </p>
            <div className="rule-actions">
              <button type="button" className="outline" disabled={!status || busy} onClick={() => void change(false)}>
                {status?.generated ? '重置令牌' : '生成令牌'}
              </button>
              {status?.generated && (
                <button type="button" disabled={busy} className="danger" onClick={() => void change(true)}>
                  吊销令牌
                </button>
              )}
            </div>
            {token && (
              <div>
                <div className="panel-toolbar">
                  <label htmlFor="inbox-token">本次令牌</label>{copyButton('token', token, '复制令牌')}
                </div>
                <textarea id="inbox-token" readOnly rows={2} value={token} />
              </div>
            )}
          </div>
          <details className="settings-card inbox-guide">
            <summary><Icon name="layers" />配置快捷指令或脚本</summary>
            <div className="guide-body">
              <ol>
                <li><strong>听写任务</strong><p>在手机的「快捷指令」中添加「听写文本」。</p></li>
                <li><strong>连接收件接口</strong><p>添加「获取 URL 内容」，填入上方地址，方法选 <code>POST</code>。</p></li>
                <li><strong>填写令牌与正文</strong><p>请求头 <code>Authorization</code> 填入 <code>Bearer</code>、一个空格和令牌。请求体选 <code>JSON</code>，将 <code>text</code> 的值设为听写文本。</p></li>
              </ol>
              <div className="panel-toolbar"><strong>终端示例</strong>
                {copyButton('command', command(token || '$RX_INBOX_TOKEN'), token ? '复制含本次令牌的命令' : '复制示例命令')}
              </div>
              <p>使用已保存的令牌时，请先设置 <code>RX_INBOX_TOKEN</code> 环境变量。</p>
              <pre><code>{command('$RX_INBOX_TOKEN')}</code></pre>
            </div>
          </details>
        </>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}

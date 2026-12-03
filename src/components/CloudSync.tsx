'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { workspaceRepository as repo } from '@/storage/localRepository';
import { syncClient } from '@/lib/syncClient';
import { Icon } from './Icons';

export function CloudSync() {
  const [user] = useState(() => repo.profile().user);
  const [status, setStatus] = useState('待同步');
  const [last, setLast] = useState(() => (user ? repo.readSyncMetadata().lastSyncedAt : null));
  const [open, setOpen] = useState(false);
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const manual = useRef<() => void>(() => {});
  const changingAccount = useRef(false);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  useEffect(() => {
    let active = true;
    let running = false;
    let again = false;
    let timer: ReturnType<typeof setTimeout>;
    async function sync() {
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        if (!navigator.onLine) {
          setStatus('待同步（离线）');
          return;
        }
        const session = await syncClient.me();
        if (!active || changingAccount.current || repo.profile().user?.id !== user?.id) return;
        if (repo.activate(session.user)) {
          window.location.reload();
          return;
        }
        if (!user) return;
        setStatus('同步中');
        const sent = repo.request(user.id);
        const response = await syncClient.sync(user.id, sent);
        if (!active || changingAccount.current) return;
        repo.acknowledge(user.id, sent, response);
        const meta = repo.readSyncMetadata();
        setLast(meta.lastSyncedAt);
        again ||= !!meta.pendingEvents.length || meta.presetsDirty;
        setStatus(again ? '待同步' : '已同步');
        setError('');
      } catch (err) {
        if (active) {
          setStatus('待同步（离线）');
          setError(err instanceof Error ? err.message : '连接云端失败');
        }
      } finally {
        running = false;
        if (active && again) {
          again = false;
          schedule();
        }
      }
    }
    const schedule = () => {
      if (!user) return;
      setStatus(navigator.onLine ? '待同步' : '待同步（离线）');
      clearTimeout(timer);
      timer = setTimeout(() => void sync(), 1500);
    };
    const foreground = () => {
      if (user && document.visibilityState === 'visible') void sync();
    };
    const offline = () => setStatus('待同步（离线）');
    const online = () => { if (user) void sync(); };
    manual.current = () => void sync();
    if (user) void sync();
    window.addEventListener('rixu-dirty', schedule);
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', foreground);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener('rixu-dirty', schedule);
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', foreground);
    };
  }, [user]);
  async function authenticate(form: HTMLFormElement) {
    changingAccount.current = true;
    const fields = new FormData(form);
    setBusy(true);
    setError('');
    try {
      const session = await syncClient.authenticate(register ? 'register' : 'login', {
        username: String(fields.get('username') ?? ''),
        password: String(fields.get('password') ?? ''),
        inviteCode: String(fields.get('inviteCode') ?? ''),
      });
      repo.activate(session.user);
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请重试。');
    } finally {
      changingAccount.current = false;
      setBusy(false);
    }
  }
  async function logout() {
    changingAccount.current = true;
    setBusy(true);
    try {
      await syncClient.logout();
      repo.activate(null);
      window.location.reload();
    } catch {
      setError('退出失败，请检查网络后重试。');
    } finally {
      changingAccount.current = false;
      setBusy(false);
    }
  }
  const tone = !user || status.includes('离线') ? 'idle' : status === '已同步' ? 'synced' : 'pending';
  const feedback = error && <p className="cloud-error" role="status">{error}</p>;

  return (
    <>
      <button
        type="button"
        className="cloud-trigger sync-badge" data-tone={tone}
        title={user ? '云同步 · ' + status : '云同步'}
        aria-haspopup="dialog"
        onClick={() => {
          setError('');
          setOpen(true);
          if (!user) manual.current();
        }}
      >
        <Icon name="drive" />
        <span>{user ? (status === '待同步（离线）' ? '离线待同步' : status) : '云同步'}</span>
      </button>
      {createPortal(
        <dialog className="cloud-dialog" ref={dialog} aria-labelledby="cloud-title" onClose={() => setOpen(false)}>
          <div className="dialog-head">
            <div className="ai-heading"><Icon name="drive" /><h2 id="cloud-title">云端账号与同步</h2></div>
            <button type="button" className="icon" aria-label="关闭" onClick={() => setOpen(false)}>
              <Icon name="close" />
            </button>
          </div>
          {user ? (
            <div className="form-body">
              <section className="account-card">
                <div className="account-identity">
                  <span className="account-seal" aria-hidden="true">{Array.from(user.username)[0]}</span>
                  <div><small>当前账号</small><h3>{user.username}</h3></div>
                  <span className="sync-badge" data-tone={tone}>{status}</span>
                </div>
                <p aria-live="polite">上次同步 <span>{last ? new Date(last).toLocaleString('zh-CN') : '尚未同步'}</span></p>
              </section>
              <div className="account-actions">
                <button
                  type="button"
                  className="primary"
                  disabled={busy || status === '同步中'}
                  onClick={() => manual.current()}
                >
                  立即同步
                </button>
                <button type="button" className="outline" disabled={busy} onClick={() => void logout()}>
                  退出登录
                </button>
              </div>
              {feedback}
            </div>
          ) : (
            <form
              className="form-body"
              onSubmit={(event) => {
                event.preventDefault();
                void authenticate(event.currentTarget);
              }}
            >
              <div className="segmented" role="group" aria-label="账号方式">
                {(['登录', '注册'] as const).map((label, i) => <button key={label} type="button"
                  disabled={busy} aria-pressed={register === (i === 1)} onClick={() => {
                    setRegister(i === 1);
                    setError('');
                  }}>{label}</button>)}
              </div>
              <p className="cloud-intro">登录后，个人任务卡与外观预设会自动合并。示例卡片仅保存在本机。</p>
              <label>
                账号
                <input
                  name="username"
                  autoComplete="username"
                  placeholder="用户名或邮箱"
                  required
                  maxLength={160}
                />
              </label>
              <label>
                密码
                <input
                  name="password"
                  type="password"
                  required
                  minLength={register ? 8 : 1}
                  maxLength={256}
                  autoComplete={register ? 'new-password' : 'current-password'}
                />
              </label>
              {register && (
                <label>
                  邀请码
                  <input name="inviteCode" placeholder="按需填写" maxLength={512} />
                </label>
              )}
              <button className="primary" disabled={busy}>
                {busy ? '正在连接…' : register ? '注册并同步' : '登录并同步'}
              </button>
              {feedback}
            </form>
          )}
        </dialog>,
        document.body,
      )}
    </>
  );
}

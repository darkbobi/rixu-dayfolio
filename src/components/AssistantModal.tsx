'use client';

import { useEffect, useRef, useState } from 'react';
import { formatDaySummary } from '@/domain/assistant';
import { dayKey } from '@/domain/schedule';
import type { TaskCard } from '@/domain/schemas';
import { Icon } from './Icons';

interface LogMessage {
  id: number;
  text: string;
  ask: boolean;
}

interface AssistantModalProps {
  open: boolean;
  cards: readonly TaskCard[];
  onClose: () => void;
  onExecute: (command: string, scopeDay: string) => { reply: string; resolvedDay: string };
  onQuickAdd: (date: string) => void;
}

export function AssistantModal({ open, cards, onClose, onExecute, onQuickAdd }: AssistantModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const msgSeq = useRef(1);

  const [scopeDay, setScopeDay] = useState(() => dayKey(new Date()));
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<LogMessage[]>(() => [
    { id: 0, text: formatDaySummary(cards, dayKey(new Date()), false), ask: false },
  ]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [messages]);

  const appendMessage = (text: string, ask: boolean) => {
    msgSeq.current += 1;
    setMessages((prev) => [...prev, { id: msgSeq.current, text, ask }]);
  };

  const runCommand = (text: string) => {
    appendMessage(text, true);
    const result = onExecute(text, scopeDay);
    if (result.resolvedDay !== scopeDay) {
      setScopeDay(result.resolvedDay);
    }
    appendMessage(result.reply, false);
  };

  return (
    <dialog
      ref={dialogRef}
      id="ai"
      aria-labelledby="aiTitle"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="dialog-head">
        <div className="ai-heading">
          <Icon name="spark" />
          <h2 id="aiTitle">任务助手</h2>
        </div>
        <button type="button" className="icon" onClick={onClose} aria-label="关闭">
          <Icon name="close" />
        </button>
      </div>

      <div className="form-body">
        <label>
          任务日期
          <input
            id="aiDay"
            type="date"
            aria-describedby="dayHint"
            value={scopeDay}
            onChange={(e) => {
              const nextDay = e.target.value || dayKey(new Date());
              setScopeDay(nextDay);
              appendMessage(formatDaySummary(cards, nextDay, false), false);
            }}
          />
        </label>
        <small id="dayHint">按开始日期查找。只设了截止日期的任务按截止日期查找。</small>

        <div id="aiActions">
          <button type="button" className="outline" onClick={() => runCommand('查看当天任务')}>
            查看当天任务
          </button>
          <button type="button" className="outline" onClick={() => onQuickAdd(scopeDay)}>
            <Icon name="plus" />
            快速新建
          </button>
        </div>

        <div id="conversation" role="log" aria-label="指令记录" ref={logRef}>
          {messages.map((m) => (
            <p key={m.id} className={m.ask ? 'ask' : undefined}>
              {m.text}
            </p>
          ))}
        </div>

        <form
          id="aiForm"
          onSubmit={(e) => {
            e.preventDefault();
            const cmd = prompt.trim();
            if (!cmd) return;
            setPrompt('');
            runCommand(cmd);
          }}
        >
          <div className="command-label">
            <label htmlFor="prompt">本地指令</label>
            <button
              type="button"
              onClick={() => {
                setPrompt('新增 14:00 整理笔记');
                inputRef.current?.focus();
              }}
            >
              填入示例
            </button>
          </div>
          <div className="send-row">
            <input
              ref={inputRef}
              id="prompt"
              required
              autoComplete="off"
              placeholder="例如：新增 14:00 整理笔记"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
            <button type="submit" className="primary">
              执行
            </button>
          </div>
        </form>

        <details className="syntax">
          <summary>查看支持的本地指令</summary>
          今天有什么
          <br />
          查看全部
          <br />
          查看 任务名
          <br />
          新增 14:00 任务名
          <br />
          完成 任务名
          <br />
          撤销完成 任务名
          <br />
          删除 任务名
          <br />
          改名 原名 为 新名
          <br />
          改正文 任务名 为 新正文
        </details>
      </div>
    </dialog>
  );
}

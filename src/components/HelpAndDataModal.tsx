'use client';

import { useEffect, useRef, useState } from 'react';
import type { WorkspaceKind } from '@/domain/schemas';
import { Icon } from './Icons';

interface HelpAndDataModalProps {
  open: boolean;
  workspaceKind: WorkspaceKind;
  hasPersonal: boolean;
  onClose: () => void;
  onSwitchWorkspace: () => void;
  onExportBackup: () => void;
  onImportBackup: (rawJson: string, mode: 'merge' | 'replace') => string | null;
}

export function HelpAndDataModal({
  open,
  workspaceKind,
  hasPersonal,
  onClose,
  onSwitchWorkspace,
  onExportBackup,
  onImportBackup,
}: HelpAndDataModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importError, setImportError] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError('');
    try {
      const text = await file.text();
      const err = onImportBackup(text, importMode);
      if (err) setImportError(err);
    } catch {
      setImportError('读取备份文件失败，请重试。');
    }
  };

  return (
    <dialog
      ref={dialogRef}
      id="help"
      aria-labelledby="helpTitle"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="dialog-head">
        <h2 id="helpTitle">操作说明与数据管理</h2>
        <button type="button" className="icon" onClick={onClose} aria-label="关闭">
          <Icon name="close" />
        </button>
      </div>

      <div className="form-body">
        <dl className="help-list">
          <div>
            <dt>查看、编辑与删除</dt>
            <dd>轻点前面的卡片进入编辑（可修改、删除或撤销完成）。轻点后面的卡边，将那张卡抽到前面。</dd>
          </div>
          <div>
            <dt>完成任务</dt>
            <dd>长按卡面即可压印完成，或用键盘聚焦卡片后长按空格。完成后也可随时撤销。</dd>
          </div>
          <div>
            <dt>摆放卡片</dt>
            <dd>用手柄拖到另一张卡上叠放，拖到插入线单放。轻点手柄也可以直接选择目标位置。</dd>
          </div>
        </dl>

        <div className="space-link">
          <span>示例和个人任务分别保存在本机。</span>
          <button type="button" className="outline" onClick={onSwitchWorkspace}>
            {workspaceKind === 'sample'
              ? hasPersonal
                ? '回到我的任务卡'
                : '开始我的任务卡'
              : '查看示例工作台'}
          </button>
        </div>

        <div className="backup-section">
          <span>本机备份与恢复（JSON）</span>
          <div className="backup-actions">
            <button type="button" className="outline" onClick={onExportBackup}>
              <Icon name="download" />
              导出备份
            </button>
            <button
              type="button"
              className="outline"
              onClick={() => {
                setImportMode('merge');
                fileInputRef.current?.click();
              }}
            >
              <Icon name="upload" />
              合并导入
            </button>
            <button
              type="button"
              className="outline"
              onClick={() => {
                setImportMode('replace');
                fileInputRef.current?.click();
              }}
            >
              覆盖恢复
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => void handleFileChange(e)}
          />
          <p className="backup-hint">
            当前阶段数据保存在本机浏览器，建议定期导出 JSON 备份；合并导入会保留现有卡片并补充新卡片。
          </p>
          {importError && (
            <p id="formError" role="alert">
              {importError}
            </p>
          )}
        </div>
      </div>
    </dialog>
  );
}

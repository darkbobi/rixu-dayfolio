'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { applyAgentProposals, undoAgentRound } from '@/domain/agent/executor';
import type { AgentAction } from '@/domain/agent/schemas';
import { executeAssistantCommand } from '@/domain/assistant';
import { mergeImportedCards, parseBackupJson, serializeBackup } from '@/domain/backup';
import {
  completeCard,
  filterCards,
  postponeCard,
  restoreCard,
  seedSampleCards,
  softDeleteCard,
  uncompleteCard,
  upsertCard,
  visibleCards,
} from '@/domain/cards';
import { GROUPS } from '@/domain/constants';
import { applyPlacement, computePagePiles, renamePile } from '@/domain/piles';
import { classifyTask, dayKey } from '@/domain/schedule';
import type { CardLook, PlacementInstruction, TaskCard, TaskStatus, WorkspaceKind } from '@/domain/schemas';
import { workspaceRepository } from '@/storage/localRepository';
import type { ApplyResult } from './AgentProposals';
import { AssistantModal } from './AssistantModal';
import { AppShell } from './AppShell';
import { CardEditorModal, type CardEditorSavePayload } from './CardEditorModal';
import { initialPresets, PresetNameError, type LookPreset } from '@/domain/lookPresets';
import { PresetSettings } from './PresetSettings';
import { DeckBoard, type DeckMotion, type ExtraFieldKey } from './DeckBoard';
import { HelpAndDataModal } from './HelpAndDataModal';
import { Icon } from './Icons';
import { PlacementModal } from './PlacementModal';
import type { WorkbenchShellActions } from './shellTypes';

interface ToastState {
  message: string;
  actionLabel?: string;
  onAction?: (latest: TaskCard[]) => void;
}

interface EditorState {
  open: boolean;
  cardId: string | null;
  defaultDeadline: string;
  focusExtra: ExtraFieldKey | null;
}

interface PlacementState {
  open: boolean;
  cardId: string | null;
  whole: boolean;
}

const emptySubscribe = () => () => {};

function readHashStatus(): TaskStatus {
  if (typeof window === 'undefined') return 'active';
  const hash = window.location.hash.slice(1);
  if (hash === 'active' || hash === 'late' || hash === 'done') return hash;
  return 'active';
}

function loadInitialWorkspace(): {
  kind: WorkspaceKind;
  hasPersonal: boolean;
  records: TaskCard[];
  storageIssue: string;
} {
  try {
    const hasPersonal = workspaceRepository.hasPersonalWorkspace();
    const kind: WorkspaceKind = hasPersonal ? 'personal' : 'sample';
    const loaded = workspaceRepository.load(kind);
    if (loaded !== null) {
      return { kind, hasPersonal, records: loaded, storageIssue: '' };
    }
    if (kind === 'sample') {
      const seeded = seedSampleCards();
      try {
        workspaceRepository.save('sample', seeded);
      } catch {
        // Ignore storage write errors on initial sample seed
      }
      return { kind, hasPersonal, records: seeded, storageIssue: '' };
    }
    return { kind, hasPersonal, records: [], storageIssue: '' };
  } catch {
    const seeded = seedSampleCards();
    return { kind: 'sample', hasPersonal: false, records: seeded, storageIssue: '读取本机数据失败，已切换示例' };
  }
}

function readPresetLibrary() {
  try {
    return { items: workspaceRepository.loadPresets(), issue: '' };
  } catch {
    return { items: initialPresets, issue: '预设读取失败，暂时显示内置搭配' };
  }
}

function WorkbenchInner() {
  const initial = useMemo(() => loadInitialWorkspace(), []);
  const [slot] = useState(() => workspaceRepository.profile().slot);

  const [workspaceKind, setWorkspaceKind] = useState<WorkspaceKind>(initial.kind);
  const [hasPersonal, setHasPersonal] = useState<boolean>(initial.hasPersonal);
  const [records, setRecords] = useState<TaskCard[]>(initial.records);
  const [storageIssue, setStorageIssue] = useState<string>(initial.storageIssue);
  const [page, setPage] = useState<TaskStatus>(() => readHashStatus());
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [showFirstHint, setShowFirstHint] = useState<boolean>(() => !workspaceRepository.hasSeenFirstHint());

  const [editorState, setEditorState] = useState<EditorState>({
    open: false,
    cardId: null,
    defaultDeadline: '',
    focusExtra: null,
  });
  const [looksCardId, setLooksCardId] = useState<string | null>(null);
  const [library, setLibrary] = useState(readPresetLibrary);
  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => workspaceRepository.subscribePresetChanges(() => setLibrary(readPresetLibrary())), []);

  const deletePreset = (id: string) => {
    try {
      setLibrary({ items: workspaceRepository.deletePreset(id,slot), issue: '' });
      return null;
    } catch {
      return '预设删除失败，请检查本机存储后重试';
    }
  };

  const savePreset = (draft: LookPreset) => {
    try {
      setLibrary({ items: workspaceRepository.savePreset(draft,slot), issue: '' });
      return null;
    } catch (error) {
      if (error instanceof PresetNameError) return error.message;
      return '预设保存失败，请检查本机存储后重试';
    }
  };
  const [undoneRounds, setUndoneRounds] = useState<ReadonlySet<string>>(() => new Set());
  const [reviewReceipts, setReviewReceipts] = useState<Record<string,ApplyResult>>({});
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [placementState, setPlacementState] = useState<PlacementState>({
    open: false,
    cardId: null,
    whole: false,
  });

  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string, action?: { label: string; onAction: (latest: TaskCard[]) => void }) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({
      message,
      actionLabel: action?.label,
      onAction: action?.onAction,
    });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, action ? 5000 : 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const commitRecords = useCallback(
    (next: TaskCard[], kind: WorkspaceKind = workspaceKind, baseline = records) => {
      setRecords(next);
      try {
        workspaceRepository.save(kind, next, baseline, slot);
        if (kind === 'personal') setRecords(workspaceRepository.load(kind) ?? next);
        setStorageIssue('');
        if (kind === 'personal') setHasPersonal(true);
      } catch {
        setStorageIssue('本机存储空间不足或被禁用，改动未持久保存');
      }
    },
    [workspaceKind, records, slot],
  );

  // Sync URL hash <-> tab
  useEffect(() => {
    const onHashChange = () => setPage(readHashStatus());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Periodic deadline check so overdue cards move automatically
  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Cross-tab storage sync
  useEffect(() => {
    return workspaceRepository.subscribeExternalChange((changedKind) => {
      const available = workspaceRepository.hasPersonalWorkspace();
      setHasPersonal(available);
      if (!hasPersonal && available && changedKind === 'personal' && workspaceKind === 'sample') {
        setWorkspaceKind('personal');
        setRecords(workspaceRepository.load('personal') ?? []);
        return;
      }
      if (changedKind !== workspaceKind) return;
      try {
        const reloaded = workspaceRepository.load(changedKind);
        if (reloaded !== null) {
          setRecords(reloaded);
          setStorageIssue('');
        }
      } catch {
        setStorageIssue('其他标签页写入了异常数据');
      }
    });
  }, [workspaceKind, hasPersonal]);

  const activeRecords = useMemo(() => visibleCards(records), [records]);
  const cardsById = useMemo(() => new Map(activeRecords.map((c) => [c.id, c])), [activeRecords]);
  const [keyword, setKeyword] = useState('');
  const [todayOnly, setTodayOnly] = useState(false);
  const filtering = Boolean(keyword.trim()) || todayOnly;
  const matches = useMemo(() => filterCards(activeRecords, keyword, todayOnly, nowTick), [activeRecords, keyword, todayOnly, nowTick]);
  const piles = useMemo(() => computePagePiles(matches, page, nowTick), [matches, page, nowTick]);
  const clearFilters = useCallback(() => {
    setKeyword('');
    setTodayOnly(false);
  }, []);

  const statusCounts = useMemo(() => {
    const counts: Record<TaskStatus, number> = { active: 0, late: 0, done: 0 };
    for (const card of activeRecords) {
      counts[classifyTask(card, nowTick)] += 1;
    }
    return counts;
  }, [activeRecords, nowTick]);

  const deckMotion = useRef<DeckMotion>(null);
  const [completionPulse, setCompletionPulse] = useState(0);

  const closeLooks = useCallback(() => setLooksCardId(null), []);
  if (looksCardId && !piles.some((pile) => pile.cards.at(-1)?.id === looksCardId)) {
    setLooksCardId(null);
  }

  const switchPage = useCallback((nextPage: TaskStatus) => {
    setPage(nextPage);
    if (typeof window !== 'undefined' && window.location.hash !== `#${nextPage}`) {
      window.history.replaceState(null, '', `#${nextPage}`);
    }
  }, []);

  const shellActions = useMemo<WorkbenchShellActions>(() => ({
    clearFilters,
    openAssistant: () => setAssistantOpen(true),
    openHelp: () => setHelpOpen(true),
    openSettings: () => {
      closeLooks();
      setSettingsOpen(true);
    },
    selectStatus: switchPage,
    toggleTodayOnly: () => setTodayOnly((value) => !value),
  }), [clearFilters, closeLooks, switchPage]);

  const switchWorkspace = useCallback(
    (targetKind: WorkspaceKind) => {
      try {
        const loaded = workspaceRepository.load(targetKind);
        const nextRecords = loaded ?? (targetKind === 'sample' ? seedSampleCards() : []);
        if (loaded === null) {
          workspaceRepository.save(targetKind, nextRecords);
        }
        setLooksCardId(null);
        setWorkspaceKind(targetKind);
        setRecords(nextRecords);
        setHasPersonal(workspaceRepository.hasPersonalWorkspace());
        setStorageIssue('');
        showToast(targetKind === 'personal' ? '已切换到我的工作台' : '已切换到示例工作台');
      } catch {
        showToast('切换工作台失败，请检查浏览器存储权限');
      }
    },
    [showToast],
  );

  const openEditor = useCallback((cardId: string | null = null, defaultDeadline = '', focusExtra: ExtraFieldKey | null = null) => {
    setEditorState({ open: true, cardId, defaultDeadline, focusExtra });
  }, []);

  const handleSaveCard = (id: string | null, payload: CardEditorSavePayload): string | null => {
    try {
      const now = Date.now();
      const { records: next, card } = upsertCard(records, id, payload, { front: !id, now });
      commitRecords(next);
      setNowTick(now);
      setEditorState((prev) => ({ ...prev, open: false }));
      const dest = classifyTask(card, now);
      if (dest !== page) switchPage(dest);
      showToast(id ? `已更新「${card.title}」` : `已新建「${card.title}」`);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : '保存失败，请重试。';
    }
  };

  const handlePostpone = (id: string, days: number, draft?: CardEditorSavePayload): string | null => {
    try {
      const now = Date.now();
      const original = cardsById.get(id);
      if (!original) throw new Error('这张卡已不存在');
      const base = draft ? upsertCard(records, id, draft, { now }).records : records;
      const { records: next, card } = postponeCard(base, id, days, now);
      commitRecords(next);
      setEditorState((prev) => ({ ...prev, open: false }));
      setNowTick(now);
      switchPage('active');
      showToast(`「${card.title}」已推迟至 ${card.deadline?.replace('T', ' ')}`, {
        label: '撤销',
        onAction: (latest) => {
          const current = latest.find((item) => item.id === id && !item.deletedAt);
          if (!current || current.start !== card.start || current.deadline !== card.deadline) {
            showToast('卡片日程已变更');
            return;
          }
          const restored = upsertCard(latest, id, { start: original.start, deadline: original.deadline });
          commitRecords(restored.records);
          switchPage(classifyTask(restored.card));
          showToast('已恢复原日程');
        },
      });
      return null;
    } catch (error) {
      const message = error instanceof Error ? error.message : '顺延失败';
      showToast(message);
      return message;
    }
  };

  const handleDeleteCard = useCallback(
    (id: string) => {
      try {
        const now = Date.now();
        const { records: next, deleted } = softDeleteCard(records, id, now);
        commitRecords(next);
        setEditorState((prev) => ({ ...prev, open: false }));
        showToast(`已删除「${deleted.title}」`, {
          label: '撤销',
          onAction: () => {
            try {
              const restoredRes = restoreCard(next, deleted.id, Date.now());
              commitRecords(restoredRes.records);
              showToast(`已恢复「${deleted.title}」`);
            } catch {
              showToast('撤销删除失败');
            }
          },
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : '删除失败');
      }
    },
    [records, commitRecords, showToast],
  );

  const handleCompleteCard = useCallback(
    (id: string) => {
      const existing = cardsById.get(id);
      if (!existing || existing.completed) return;
      try {
        const now = Date.now();
        const { records: next, card } = completeCard(records, id, now);
        setCompletionPulse(value => value + 1);
        commitRecords(next);
        setNowTick(now);
        showToast(`「${card.title}」已移入已完成`, {
          label: '撤销',
          onAction: () => {
            try {
              const undoRes = uncompleteCard(next, card.id, Date.now());
              commitRecords(undoRes.records);
              showToast(`已将「${card.title}」移回未完成`);
            } catch {
              showToast('撤销失败');
            }
          },
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : '操作未完成');
      }
    },
    [cardsById, records, commitRecords, showToast],
  );

  const handleUncompleteCard = useCallback(
    (id: string) => {
      try {
        const now = Date.now();
        const { records: next, card } = uncompleteCard(records, id, now);
        commitRecords(next);
        setNowTick(now);
        setEditorState((prev) => ({ ...prev, open: false }));
        const dest = classifyTask(card, now);
        switchPage(dest);
        showToast(`「${card.title}」已移回${GROUPS[dest].label}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '撤销完成失败');
      }
    },
    [records, commitRecords, showToast, switchPage],
  );

  const handlePromoteCard = useCallback(
    (id: string) => {
      try {
        const now = Date.now();
        const { records: next } = upsertCard(records, id, {}, { front: true, now });
        deckMotion.current?.capture(id);
        commitRecords(next);
      } catch (err) {
        showToast(`未能抽卡：${err instanceof Error ? err.message : '未知错误'}`);
      }
    },
    [records, commitRecords, showToast],
  );

  const handlePlaceCard = useCallback(
    (cardId: string, sourceKey: string, instruction: PlacementInstruction, ghost?: HTMLElement) => {
      try {
        const now = Date.now();
        const next = applyPlacement(records, page, cardId, sourceKey, instruction, now);
        const receivingPile = instruction.mode === 'insert' && instruction.key !== sourceKey
          ? instruction.key : undefined;
        deckMotion.current?.capture(cardId, ghost, receivingPile);
        commitRecords(next);
      } catch (err) {
        showToast(`摆放未保存：${err instanceof Error ? err.message : '位置已变化'}`);
      }
    },
    [records, page, commitRecords, showToast],
  );

  const handleApplyLook = (cardId: string, look: CardLook) => {
    try {
      const { records: next } = upsertCard(records, cardId, { look });
      commitRecords(next);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新外观失败');
    }
  };

  const handleAgentApply = (actions: AgentAction[]) => {
    const now = Date.now();
    const result = applyAgentProposals(records, library.items, actions, now, () => crypto.randomUUID());
    if (result.appliedCount) {
      const roundId = crypto.randomUUID();
      let undone = false;
      commitRecords(result.records);
      setNowTick(now);
      const undo = (latest: TaskCard[]) => {
          try {
            commitRecords(undoAgentRound(records, result.records, latest, Date.now()), workspaceKind, latest);
            undone = true;
            setUndoneRounds(prev => new Set(prev).add(roundId));
            showToast('已撤销本轮改动');
          } catch {
            showToast('卡片已有新的改动，本轮无法撤销');
          }
      };
      showToast(result.summary, { label: '撤销本轮改动', onAction: undo });
      return { ...result, roundId, notifyWithCardUndo: (message: string) =>
        undone ? showToast(message) : showToast(message, { label: '撤销本轮卡片改动', onAction: undo }) };
    }
    return result;
  };
  const handleExecuteAssistant = (command: string, scopeDay: string) => {
    const now = Date.now();
    const res = executeAssistantCommand(records, command, scopeDay, now);
    if (res.mutated) {
      if (res.records.some(card => card.completed && cardsById.get(card.id)?.completed === null)) {
        setCompletionPulse(value => value + 1);
      }
      commitRecords(res.records);
      setNowTick(now);
    }
    return { reply: res.reply, resolvedDay: res.resolvedDay };
  };

  const handleExportBackup = () => {
    const json = serializeBackup(records);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rixu-backup-${dayKey(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`已导出 ${activeRecords.length} 张卡片备份`);
  };

  const handleImportBackup = (rawJson: string, mode: 'merge' | 'replace'): string | null => {
    try {
      const imported = parseBackupJson(rawJson);
      const merged = mergeImportedCards(records, imported, mode);
      commitRecords(merged);
      setHelpOpen(false);
      showToast(`已${mode === 'merge' ? '合并导入' : '覆盖恢复'} ${imported.length} 张卡片`);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : '导入失败，请检查文件格式。';
    }
  };

  const dismissHint = () => {
    workspaceRepository.markFirstHintSeen();
    setShowFirstHint(false);
  };

  const editingCard = editorState.cardId ? (cardsById.get(editorState.cardId) ?? null) : null;
  const placingCard = placementState.cardId ? (cardsById.get(placementState.cardId) ?? null) : null;
  const isSample = workspaceKind === 'sample';

  return (
    <>
      <AppShell
        actions={shellActions}
        context={{ activePage: page, counts: statusCounts, filtering, todayOnly, workspaceKind }}
      >
        <main className="workbench-content">
          <header className="workspace-head">
            <div className="workspace-title">
              <time className="workspace-date" dateTime={dayKey(new Date(nowTick))}>
                {new Date(nowTick).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}
              </time>
              <h1 id="workspaceTitle">{isSample ? '示例工作台' : '我的任务卡'}</h1>
              <span id="total">共 {activeRecords.length} 张</span>
            </div>
            <div className="workspace-tools">
              <button type="button" className="outline" id="assistant" aria-label="任务助手" title="任务助手" aria-haspopup="dialog" onClick={shellActions.openAssistant}>
                <Icon name="spark" /><span>任务助手</span>
              </button>
              <button
                type="button"
                className="primary"
                id="new"
                onClick={() => {
                  if (isSample) switchWorkspace('personal');
                  else openEditor(null);
                }}
              >
                <Icon name={isSample ? 'arrow' : 'plus'} />
                <span>{isSample ? (hasPersonal ? '返回我的工作台' : '开始使用') : '新建卡片'}</span>
              </button>
            </div>
          </header>

          {library.issue && <p role="alert">{library.issue}</p>}
          {storageIssue && <p role="alert">{storageIssue}</p>}

          <section className="workspace-frame" aria-labelledby="workspaceTitle">
            <div className="workspace-toolbar">
              <div className="status-switch" data-page={page} role="group" aria-label="任务分区">
                {(['active', 'late', 'done'] as const).map((status) => (
                  <button key={status} type="button" aria-pressed={page === status} onClick={() => switchPage(status)}>
                    {GROUPS[status].label}
                    <span key={status === 'done' ? completionPulse : 0}
                      className={status === 'done' && completionPulse ? 'completion-pulse' : undefined}>{statusCounts[status]}</span>
                  </button>
                ))}
              </div>
              <div className="filter-bar">
                <div className="filter-search">
                  <Icon name="search" />
                  <input aria-label="搜索卡片" placeholder="搜索卡片" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
                  {keyword && <button type="button" aria-label="清空搜索" onClick={() => setKeyword('')}><Icon name="close" /></button>}
                </div>
                <button type="button" className="outline" aria-pressed={todayOnly} onClick={() => setTodayOnly(!todayOnly)}><Icon name="calendar" />只看今天</button>
              </div>
            </div>

            {showFirstHint && !filtering && (
              <aside id="firstHint" aria-label="首次使用提示">
                <Icon name="hand" />
                <span>试试拖动卡片叠放，长按卡面即可完成。</span>
                <button type="button" className="icon" id="dismissHint" aria-label="收起操作提示" onClick={dismissHint}>
                  <Icon name="close" />
                </button>
              </aside>
            )}

            {filtering && !piles.length ? (
              <div className="workspace-empty">
                <h2>这一栏暂无匹配的卡片</h2>
                <button type="button" className="outline" onClick={clearFilters}>清除筛选</button>
              </div>
            ) : <DeckBoard
              onRename={(key, name) => {
                try {
                  commitRecords(renamePile(records, page, key, name));
                } catch (error) {
                  showToast(error instanceof Error ? error.message : '卡摞名称未保存');
                }
              }}
              motionRef={deckMotion}
              filtering={filtering}
              page={page}
              piles={piles}
              totalCards={activeRecords.length}
              cardsById={cardsById}
              onTapFront={(id, extra) => openEditor(id, '', extra ?? null)}
              presets={library.items}
              looksCardId={looksCardId}
              onOpenLooks={setLooksCardId}
              onCloseLooks={closeLooks}
              onApplyLook={handleApplyLook}
              onPromote={handlePromoteCard}
              onComplete={handleCompleteCard}
              onPlace={handlePlaceCard}
              onOpenPlacement={(cardId, whole) => setPlacementState({ open: true, cardId, whole })}
              onOpenSample={isSample ? undefined : () => switchWorkspace('sample')}
              onOpenNew={() => openEditor(null)}
            />}
          </section>

        </main>
      </AppShell>

      {editorState.open && (
        <CardEditorModal
          open
          card={editingCard}
          defaultDeadline={editorState.defaultDeadline}
          focusExtra={editorState.focusExtra}
          workspaceKind={workspaceKind}
          onClose={() => setEditorState((prev) => ({ ...prev, open: false }))}
          onSave={handleSaveCard}
          onPostpone={handlePostpone}
          onDelete={handleDeleteCard}
          onUncomplete={handleUncompleteCard}
        />
      )}

      {settingsOpen && <PresetSettings presets={library.items} onSave={savePreset} onDelete={deletePreset} onClose={() => setSettingsOpen(false)} />}

      {assistantOpen && (
        <AssistantModal
          open
          key={workspaceKind}
          personal={!isSample}
          undoneRounds={undoneRounds}
          receipts={reviewReceipts}
          remember={(key,result)=>setReviewReceipts(prev=>({...prev,[key]:result}))}
          cards={activeRecords}
          presets={library.items}
          account={workspaceRepository.profile().user?.id ?? null}
          onApply={handleAgentApply}
          onRuleFeedback={showToast}
          toast={toast && <div role="status">{toast.message} {toast.onAction && <button type="button" className="outline" onClick={() => toast.onAction?.(records)}>{toast.actionLabel}</button>}</div>}
          onClose={() => setAssistantOpen(false)}
          onExecute={handleExecuteAssistant}
          onQuickAdd={(date) => {
            setAssistantOpen(false);
            openEditor(null, date);
          }}
        />
      )}

      {helpOpen && (
        <HelpAndDataModal
          open
          workspaceKind={workspaceKind}
          hasPersonal={hasPersonal}
          onClose={() => setHelpOpen(false)}
          onSwitchWorkspace={() => {
            setHelpOpen(false);
            switchWorkspace(isSample ? 'personal' : 'sample');
          }}
          onExportBackup={handleExportBackup}
          onImportBackup={handleImportBackup}
        />
      )}

      {placementState.open && placingCard && (
        <PlacementModal
          open
          card={placingCard}
          whole={placementState.whole}
          piles={piles}
          onClose={() => setPlacementState((prev) => ({ ...prev, open: false }))}
          onPlace={(cardId, sourceKey, instruction) => {
            setPlacementState((prev) => ({ ...prev, open: false }));
            handlePlaceCard(cardId, sourceKey, instruction);
          }}
        />
      )}

      <div id="toast" role="status" className={toast ? 'show' : ''}>
        {toast && (
          <>
            <span>{toast.message}</span>
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  const fn = toast.onAction;
                  setToast(null);
                  fn?.(records);
                }}
              >
                {toast.actionLabel}
              </button>
            )}
          </>
        )}
      </div>
    </>
  );
}

export function Workbench() {
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  if (!isClient) {
    return (
      <main style={{ paddingBlock: 48, color: 'var(--muted)', fontSize: 14 }}>
        正在载入日序工作台…
      </main>
    );
  }

  return <WorkbenchInner />;
}

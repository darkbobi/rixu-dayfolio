'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { executeAssistantCommand } from '@/domain/assistant';
import { mergeImportedCards, parseBackupJson, serializeBackup } from '@/domain/backup';
import {
  completeCard,
  filterCards,
  postponeCard,
  type PostponePreset,
  restoreCard,
  seedSampleCards,
  softDeleteCard,
  uncompleteCard,
  upsertCard,
  visibleCards,
} from '@/domain/cards';
import { GROUPS } from '@/domain/constants';
import { applyPlacement, computePagePiles } from '@/domain/piles';
import { classifyTask, contextText, dayKey, localStamp, scheduleText } from '@/domain/schedule';
import type { CardLook, PlacementInstruction, TaskCard, TaskStatus, WorkspaceKind } from '@/domain/schemas';
import { workspaceRepository } from '@/storage/localRepository';
import { AppearanceModal } from './AppearanceModal';
import { AssistantModal } from './AssistantModal';
import { CardEditorModal, type CardEditorSavePayload } from './CardEditorModal';
import { DeckBoard, type ExtraFieldKey } from './DeckBoard';
import { HelpAndDataModal } from './HelpAndDataModal';
import { Icon } from './Icons';
import { PlacementModal } from './PlacementModal';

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

function WorkbenchInner() {
  const initial = useMemo(() => loadInitialWorkspace(), []);

  const [workspaceKind, setWorkspaceKind] = useState<WorkspaceKind>(initial.kind);
  const [hasPersonal, setHasPersonal] = useState<boolean>(initial.hasPersonal);
  const [records, setRecords] = useState<TaskCard[]>(initial.records);
  const [storageIssue, setStorageIssue] = useState<string>(initial.storageIssue);
  const [page, setPage] = useState<TaskStatus>(() => readHashStatus());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [showFirstHint, setShowFirstHint] = useState<boolean>(() => !workspaceRepository.hasSeenFirstHint());

  const [editorState, setEditorState] = useState<EditorState>({
    open: false,
    cardId: null,
    defaultDeadline: '',
    focusExtra: null,
  });
  const [looksOpen, setLooksOpen] = useState(false);
  const [looksCardId, setLooksCardId] = useState<string | null>(null);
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
    (next: TaskCard[], kind: WorkspaceKind = workspaceKind) => {
      setRecords(next);
      try {
        workspaceRepository.save(kind, next);
        setStorageIssue('');
        if (kind === 'personal') setHasPersonal(true);
      } catch {
        setStorageIssue('本机存储空间不足或被禁用，改动未持久保存');
      }
    },
    [workspaceKind],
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
      setHasPersonal(workspaceRepository.hasPersonalWorkspace());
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
  }, [workspaceKind]);

  const activeRecords = useMemo(() => visibleCards(records), [records]);
  const cardsById = useMemo(() => new Map(activeRecords.map((c) => [c.id, c])), [activeRecords]);
  const [keyword, setKeyword] = useState('');
  const [todayOnly, setTodayOnly] = useState(false);
  const filtering = Boolean(keyword.trim()) || todayOnly;
  const matches = useMemo(() => filterCards(activeRecords, keyword, todayOnly, nowTick), [activeRecords, keyword, todayOnly, nowTick]);
  const piles = useMemo(() => computePagePiles(matches, page, nowTick), [matches, page, nowTick]);
  const clearFilters = () => {
    setKeyword('');
    setTodayOnly(false);
  };

  const statusCounts = useMemo(() => {
    const counts: Record<TaskStatus, number> = { active: 0, late: 0, done: 0 };
    for (const card of activeRecords) {
      counts[classifyTask(card, nowTick)] += 1;
    }
    return counts;
  }, [activeRecords, nowTick]);

  const selectedCard = useMemo(() => {
    const candidate = selectedId ? cardsById.get(selectedId) : undefined;
    if (candidate && matches.includes(candidate) && classifyTask(candidate, nowTick) === page) return candidate;
    return piles[0]?.cards.at(-1) ?? null;
  }, [selectedId, cardsById, nowTick, page, piles, matches]);

  const switchPage = (nextPage: TaskStatus) => {
    setPage(nextPage);
    if (typeof window !== 'undefined' && window.location.hash !== `#${nextPage}`) {
      window.history.replaceState(null, '', `#${nextPage}`);
    }
  };

  const switchWorkspace = useCallback(
    (targetKind: WorkspaceKind) => {
      try {
        const loaded = workspaceRepository.load(targetKind);
        const nextRecords = loaded ?? (targetKind === 'sample' ? seedSampleCards() : []);
        if (loaded === null) {
          workspaceRepository.save(targetKind, nextRecords);
        }
        setWorkspaceKind(targetKind);
        setRecords(nextRecords);
        setHasPersonal(workspaceRepository.hasPersonalWorkspace());
        setSelectedId(null);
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
      setSelectedId(card.id);
      setEditorState((prev) => ({ ...prev, open: false }));
      const dest = classifyTask(card, now);
      if (dest !== page) switchPage(dest);
      showToast(id ? `已更新「${card.title}」` : `已新建「${card.title}」`);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : '保存失败，请重试。';
    }
  };

  const handlePostpone = (id: string, preset: PostponePreset, draft?: CardEditorSavePayload): string | null => {
    try {
      const now = Date.now();
      const original = cardsById.get(id);
      if (!original) throw new Error('这张卡已不存在');
      const base = draft ? upsertCard(records, id, draft, { now }).records : records;
      const { records: next, card } = postponeCard(base, id, preset, now);
      commitRecords(next);
      setEditorState((prev) => ({ ...prev, open: false }));
      setSelectedId(id);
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
              setSelectedId(deleted.id);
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
        commitRecords(next);
        setNowTick(now);
        setSelectedId(card.id);
        showToast(`「${card.title}」已移入已完成`, {
          label: '撤销',
          onAction: () => {
            try {
              const undoRes = uncompleteCard(next, card.id, Date.now());
              commitRecords(undoRes.records);
              setSelectedId(card.id);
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
        setSelectedId(card.id);
        setEditorState((prev) => ({ ...prev, open: false }));
        const dest = classifyTask(card, now);
        switchPage(dest);
        showToast(`「${card.title}」已移回${GROUPS[dest].label}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '撤销完成失败');
      }
    },
    [records, commitRecords, showToast],
  );

  const handlePromoteCard = useCallback(
    (id: string) => {
      try {
        const now = Date.now();
        const { records: next } = upsertCard(records, id, {}, { front: true, now });
        commitRecords(next);
        setSelectedId(id);
      } catch (err) {
        showToast(`未能抽卡：${err instanceof Error ? err.message : '未知错误'}`);
      }
    },
    [records, commitRecords, showToast],
  );

  const handlePlaceCard = useCallback(
    (cardId: string, sourceKey: string, instruction: PlacementInstruction) => {
      try {
        const now = Date.now();
        const next = applyPlacement(records, page, cardId, sourceKey, instruction, now);
        commitRecords(next);
        setSelectedId(cardId);
      } catch (err) {
        showToast(`摆放未保存：${err instanceof Error ? err.message : '位置已变化'}`);
      }
    },
    [records, page, commitRecords, showToast],
  );

  const handleApplyLook = (cardId: string, look: CardLook) => {
    try {
      const { records: next, card } = upsertCard(records, cardId, { look });
      commitRecords(next);
      setSelectedId(card.id);
      setLooksOpen(false);
      showToast(`已更新「${card.title}」的外观`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新外观失败');
    }
  };

  const handleExecuteAssistant = (command: string, scopeDay: string) => {
    const now = Date.now();
    const res = executeAssistantCommand(records, command, scopeDay, now);
    if (res.mutated) {
      commitRecords(res.records);
      setNowTick(now);
      if (res.affectedCardId) setSelectedId(res.affectedCardId);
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
      <header className="mast">
        <div className="mast-inner">
          <div className="brand">
            <span className="brand-mark">
              <Icon name="brand" />
            </span>
            <strong>日序</strong>
            <span className="wordmark">DAYFOLIO</span>
          </div>
          <nav className="workspace-nav" aria-label="工作台工具">
            <button
              type="button"
              id="studio"
              onClick={() => {
                if (activeRecords.length === 0) {
                  showToast('先新建一张卡片再定制外观吧');
                  return;
                }
                setLooksCardId(selectedCard?.id ?? activeRecords[0]?.id ?? null);
                setLooksOpen(true);
              }}
            >
              <Icon name="palette" />
              卡片外观
            </button>
            <button type="button" id="assistant" onClick={() => setAssistantOpen(true)}>
              <Icon name="spark" />
              任务助手
            </button>
          </nav>
        </div>
      </header>

      <main>
        <header className="workspace-head">
          <div className="workspace-title">
            <h1 id="workspaceTitle">{isSample ? '示例工作台' : '我的任务卡'}</h1>
            <span id="total">共 {activeRecords.length} 张</span>
          </div>
          <div className="workspace-tools">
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

        <nav className="page-links" aria-label="任务分区">
          {(['active', 'late', 'done'] as const).map((status) => (
            <a
              key={status}
              href={`#${status}`}
              aria-current={page === status ? 'page' : undefined}
              onClick={(e) => {
                e.preventDefault();
                switchPage(status);
              }}
            >
              {GROUPS[status].label} <span>{statusCounts[status]}</span>
            </a>
          ))}
          <button
            type="button"
            id="showHelp"
            aria-label="操作说明与数据管理"
            title="操作说明与数据管理"
            onClick={() => setHelpOpen(true)}
          >
            <Icon name="help" />
            <span>操作说明</span>
          </button>
        </nav>

        <div className="filter-bar">
          <div className="filter-search">
            <input aria-label="搜索卡片" placeholder="搜索卡片" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
            {keyword && <button type="button" aria-label="清空搜索" onClick={() => setKeyword('')}>清空</button>}
          </div>
          <button type="button" className="outline" aria-pressed={todayOnly} onClick={() => setTodayOnly(!todayOnly)}>只看今天</button>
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
          filtering={filtering}
          page={page}
          piles={piles}
          totalCards={activeRecords.length}
          cardsById={cardsById}
          onTapFront={(id, extra) => {
            setSelectedId(id);
            openEditor(id, '', extra ?? null);
          }}
          onPromote={handlePromoteCard}
          onComplete={handleCompleteCard}
          onPlace={handlePlaceCard}
          onOpenPlacement={(cardId, whole) => setPlacementState({ open: true, cardId, whole })}
          onOpenNew={() => openEditor(null)}
        />}

        <footer className="workspace-foot">
          {selectedCard && (
            <details id="inspector">
              <summary>
                卡片详情<span id="detailTitle">{selectedCard.title}</span>
              </summary>
              <section id="detail" className="detail" aria-label="选中卡片详情">
                <div className="detail-text">
                  <p>{selectedCard.body || '暂无补充说明'}</p>
                  <div className="detail-meta">
                    {scheduleText(selectedCard)}
                    {selectedCard.completed
                      ? `　实际完成 ${localStamp(new Date(selectedCard.completed)).replace('T', ' ')}`
                      : ''}
                  </div>
                  {(selectedCard.mood || selectedCard.weather || selectedCard.place) && (
                    <div className="detail-meta">{contextText(selectedCard)}</div>
                  )}
                </div>
                <div className="detail-actions">
                  <button
                    type="button"
                    className="outline"
                    onClick={() => {
                      setLooksCardId(selectedCard.id);
                      setLooksOpen(true);
                    }}
                  >
                    <Icon name="palette" />
                    外观
                  </button>
                  <button type="button" className="outline" onClick={() => openEditor(selectedCard.id)}>
                    <Icon name="edit" />
                    编辑卡片
                  </button>
                  {!selectedCard.completed && <>
                    <button type="button" className="outline" onClick={() => handlePostpone(selectedCard.id, 'tomorrow')}>推迟到明天</button>
                    <button type="button" className="outline" onClick={() => handlePostpone(selectedCard.id, 'nextWeek')}>推迟到下周</button>
                  </>}
                  {selectedCard.completed && (
                    <button type="button" className="outline" onClick={() => handleUncompleteCard(selectedCard.id)}>
                      <Icon name="undo" />
                      撤销完成
                    </button>
                  )}
                  <button type="button" className="danger" onClick={() => handleDeleteCard(selectedCard.id)}>
                    <Icon name="trash" />
                    删除
                  </button>
                </div>
              </section>
            </details>
          )}
          <span id="saveStatus" role="status">
            <Icon name="drive" />
            {storageIssue || '已保存至本机'}
          </span>
        </footer>
      </main>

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

      {looksOpen && (
        <AppearanceModal
          open
          cards={activeRecords}
          initialCardId={looksCardId}
          onClose={() => setLooksOpen(false)}
          onApply={handleApplyLook}
        />
      )}

      {assistantOpen && (
        <AssistantModal
          open
          cards={activeRecords}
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

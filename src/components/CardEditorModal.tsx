'use client';

import { useEffect, useRef, useState } from 'react';
import { EDITIONS, EXTRA_PRESETS, PATTERNS, THEMES } from '@/domain/constants';
import { checkSchedule, editionOf } from '@/domain/schedule';
import type { CardEdition, CardPattern, CardTheme, TaskCard, WorkspaceKind } from '@/domain/schemas';
import { fetchTodayWeather, searchCities, type CityOption } from '@/lib/weather';
import { Icon } from './Icons';

export interface CardEditorSavePayload {
  title: string;
  start: string | null;
  deadline: string | null;
  body: string;
  mood: string;
  weather: string;
  weatherDay: string;
  place: string;
  look: {
    theme: CardTheme;
    pattern: CardPattern;
    edition?: CardEdition;
  };
}

interface CardEditorModalProps {
  open: boolean;
  card: TaskCard | null;
  defaultDeadline?: string;
  focusExtra?: 'mood' | 'weather' | 'place' | null;
  workspaceKind: WorkspaceKind;
  onClose: () => void;
  onSave: (id: string | null, payload: CardEditorSavePayload) => string | null;
  onPostpone: (id: string, preset: 'tomorrow' | 'nextWeek', draft: CardEditorSavePayload) => string | null;
  onDelete?: (id: string) => void;
  onUncomplete?: (id: string) => void;
}

export function CardEditorModal({
  open,
  card,
  defaultDeadline = '',
  focusExtra = null,
  workspaceKind,
  onClose,
  onSave,
  onPostpone,
  onDelete,
  onUncomplete,
}: CardEditorModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const weatherAbortRef = useRef<AbortController | null>(null);

  const [title, setTitle] = useState(card?.title ?? '');
  const [start, setStart] = useState(card?.start ?? '');
  const [deadline, setDeadline] = useState(card?.deadline?.slice(0, 10) ?? defaultDeadline);
  const [deadlineTime, setDeadlineTime] = useState(
    card?.deadline && card.deadline.length > 10 ? card.deadline.slice(11, 16) : '',
  );
  const [body, setBody] = useState(card?.body ?? '');

  const [moodOpen, setMoodOpen] = useState(Boolean(card?.mood || focusExtra === 'mood'));
  const [weatherOpen, setWeatherOpen] = useState(Boolean(card?.weather || focusExtra === 'weather'));
  const [placeOpen, setPlaceOpen] = useState(Boolean(card?.place || focusExtra === 'place'));
  const [mood, setMood] = useState(card?.mood ?? '');
  const [weather, setWeather] = useState(card?.weather ?? '');
  const [weatherDay, setWeatherDay] = useState(card?.weatherDay ?? '');
  const [place, setPlace] = useState(card?.place ?? '');

  const [cityQuery, setCityQuery] = useState('');
  const [cityOptions, setCityOptions] = useState<CityOption[]>([]);
  const [weatherStatus, setWeatherStatus] = useState('');

  const [theme, setTheme] = useState<CardTheme>(card?.look.theme ?? 'amber');
  const [pattern, setPattern] = useState<CardPattern>(card?.look.pattern ?? 'orbit');
  const [edition, setEdition] = useState<CardEdition>(editionOf(card?.look));

  const [scheduleError, setScheduleError] = useState('');
  const [invalidField, setInvalidField] = useState<'start' | 'deadline' | null>(null);
  const [formError, setFormError] = useState('');

  const stopWeather = () => {
    weatherAbortRef.current?.abort();
    weatherAbortRef.current = null;
    setCityOptions([]);
    setWeatherStatus('');
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
    } else if (dialog.open) {
      dialog.close();
    }
    return () => {
      weatherAbortRef.current?.abort();
    };
  }, [open]);

  const handleFindCity = async () => {
    const q = cityQuery.trim();
    if (q.length < 2) {
      stopWeather();
      setWeatherStatus('请输入至少两个字，例如上海或 Seattle。');
      return;
    }
    stopWeather();
    const controller = new AbortController();
    weatherAbortRef.current = controller;
    setWeatherStatus('正在搜索城市…');
    try {
      const results = await searchCities(q, controller.signal);
      if (weatherAbortRef.current !== controller) return;
      setCityOptions(results);
      setWeatherStatus(results.length ? '选择城市以填入当地今日天气。' : '未找到城市，请试试拼音或完整城市名。');
    } catch {
      if (weatherAbortRef.current === controller) {
        setWeatherStatus('天气服务暂不可用，可选择上方天气或手动填写。');
      }
    } finally {
      if (weatherAbortRef.current === controller) weatherAbortRef.current = null;
    }
  };

  const handleUseCity = async (city: CityOption) => {
    stopWeather();
    const controller = new AbortController();
    weatherAbortRef.current = controller;
    setWeatherStatus('正在读取天气…');
    try {
      const result = await fetchTodayWeather(city, controller.signal);
      if (weatherAbortRef.current !== controller) return;
      setWeather(result.summary);
      setWeatherDay(result.day);
      setWeatherStatus(`已填入 ${result.day} 的天气，保存卡片后生效。`);
    } catch {
      if (weatherAbortRef.current === controller) {
        setWeatherStatus('天气服务暂不可用，可选择上方天气或手动填写。');
      }
    } finally {
      if (weatherAbortRef.current === controller) weatherAbortRef.current = null;
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setScheduleError('');
    setInvalidField(null);

    if (deadlineTime && !deadline) {
      setInvalidField('deadline');
      setScheduleError('请为截止时刻选择日期。');
      return;
    }

    const startVal = start || null;
    const deadlineVal = deadline ? (deadlineTime ? `${deadline}T${deadlineTime}` : deadline) : null;
    const schedErr = checkSchedule(startVal, deadlineVal);
    if (schedErr) {
      setInvalidField(startVal ? 'deadline' : 'start');
      setScheduleError(schedErr);
      return;
    }

    const look: CardEditorSavePayload['look'] = { theme, pattern };
    if (edition !== 'relief') look.edition = edition;

    const draft = {
      title: title.trim(),
      start: startVal,
      deadline: deadlineVal,
      body,
      mood: moodOpen ? mood.trim() : '',
      weather: weatherOpen ? weather.trim() : '',
      weatherDay: weatherOpen && weather.trim() ? weatherDay : '',
      place: placeOpen ? place.trim() : '',
      look,
    };
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    const preset = submitter instanceof HTMLButtonElement ? submitter.value : '';
    const err = card && (preset === 'tomorrow' || preset === 'nextWeek')
      ? onPostpone(card.id, preset, draft)
      : onSave(card?.id ?? null, draft);

    if (err) {
      setFormError(`保存失败：${err}`);
    }
  };

  const noun = workspaceKind === 'sample' ? '示例卡片' : '卡片';
  const hasAnyExtra = Boolean(card?.mood || card?.weather || card?.place || focusExtra);

  return (
    <dialog
      ref={dialogRef}
      id="editor"
      aria-labelledby="editorTitle"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <form id="taskForm" onSubmit={handleSubmit}>
        <div className="dialog-head">
          <h2 id="editorTitle">{card ? `编辑${noun}` : `新建${noun}`}</h2>
          <button type="button" className="icon" onClick={onClose} aria-label="关闭">
            <Icon name="close" />
          </button>
        </div>

        <div className="form-body" ref={bodyRef}>
          <label>
            任务名
            <input
              required
              maxLength={100}
              name="title"
              placeholder="这次要做什么？"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoFocus
            />
          </label>

          <fieldset className="schedule-fields" aria-describedby="scheduleHint">
            <legend>任务时间</legend>
            <p id="scheduleHint">开始时间和截止日期至少填一项。</p>
            <label>
              开始时间
              <input
                type="datetime-local"
                name="start"
                aria-invalid={invalidField === 'start' ? 'true' : undefined}
                value={start}
                onChange={(e) => {
                  setStart(e.target.value);
                  setScheduleError('');
                  setInvalidField(null);
                }}
              />
            </label>
            <div className="dates">
              <label>
                截止日期
                <input
                  type="date"
                  name="deadline"
                  aria-invalid={invalidField === 'deadline' ? 'true' : undefined}
                  value={deadline}
                  onChange={(e) => {
                    setDeadline(e.target.value);
                    setScheduleError('');
                    setInvalidField(null);
                  }}
                />
              </label>
              <label>
                <span>
                  截止时刻 <small className="optional">选填</small>
                </span>
                <input
                  type="time"
                  name="deadlineTime"
                  value={deadlineTime}
                  onChange={(e) => {
                    setDeadlineTime(e.target.value);
                    setScheduleError('');
                    setInvalidField(null);
                  }}
                />
              </label>
            </div>
            <small id="deadlineHint">只填日期时，可在当天任意时间完成。</small>
            <p id="scheduleError" role="alert">
              {scheduleError}
            </p>
          </fieldset>

          <label>
            任务详情
            <textarea
              name="body"
              rows={2}
              placeholder="补充要求、步骤或想法"
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>

          <div className="editor-options">
            <details id="recordOptions" open={hasAnyExtra}>
              <summary>
                <Icon name="edit" />
                随卡记录
              </summary>
              <div className="option-body">
                <div className="extra-toggles">
                  <button
                    type="button"
                    className="outline"
                    aria-expanded={moodOpen}
                    onClick={() => setMoodOpen((v) => !v)}
                  >
                    <Icon name="mood" />
                    心情
                  </button>
                  <button
                    type="button"
                    className="outline"
                    aria-expanded={weatherOpen}
                    onClick={() => {
                      if (weatherOpen) stopWeather();
                      setWeatherOpen((v) => !v);
                    }}
                  >
                    <Icon name="weather" />
                    天气
                  </button>
                  <button
                    type="button"
                    className="outline"
                    aria-expanded={placeOpen}
                    onClick={() => setPlaceOpen((v) => !v)}
                  >
                    <Icon name="place" />
                    地点
                  </button>
                </div>

                {moodOpen && (
                  <div className="extra-panel">
                    <label>
                      我的心情
                      <input
                        name="mood"
                        maxLength={32}
                        placeholder="也可以写下自己的感受"
                        value={mood}
                        onChange={(e) => setMood(e.target.value)}
                      />
                    </label>
                    <div className="presets">
                      {EXTRA_PRESETS.mood.map((choice) => (
                        <button
                          key={choice}
                          type="button"
                          aria-pressed={mood === choice}
                          onClick={() => setMood(choice)}
                        >
                          {choice}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {weatherOpen && (
                  <div className="extra-panel">
                    <label>
                      天气记录
                      <input
                        name="weather"
                        maxLength={80}
                        placeholder="例如：小雨，微凉"
                        value={weather}
                        onChange={(e) => {
                          stopWeather();
                          setWeatherDay('');
                          setWeather(e.target.value);
                        }}
                      />
                    </label>
                    <div className="presets">
                      {EXTRA_PRESETS.weather.map((choice) => (
                        <button
                          key={choice}
                          type="button"
                          aria-pressed={weather === choice}
                          onClick={() => {
                            stopWeather();
                            setWeatherDay('');
                            setWeather(choice);
                          }}
                        >
                          {choice}
                        </button>
                      ))}
                    </div>
                    <details id="cityLookup">
                      <summary>按城市获取今日天气</summary>
                      <label htmlFor="weatherCity">城市</label>
                      <div className="send-row">
                        <input
                          id="weatherCity"
                          placeholder="例如：上海 或 Seattle"
                          autoComplete="off"
                          value={cityQuery}
                          onChange={(e) => {
                            stopWeather();
                            setCityQuery(e.target.value);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                              e.preventDefault();
                              void handleFindCity();
                            }
                          }}
                        />
                        <button type="button" className="outline" onClick={() => void handleFindCity()}>
                          搜索
                        </button>
                      </div>
                      <div id="cityOptions" className="presets">
                        {cityOptions.map((city, idx) => (
                          <button
                            key={`${city.name}-${city.latitude}-${idx}`}
                            type="button"
                            onClick={() => void handleUseCity(city)}
                          >
                            {[...new Set([city.name, city.admin1, city.country].filter(Boolean))].join(' · ')}
                          </button>
                        ))}
                      </div>
                      <small id="weatherStatus" aria-live="polite">
                        {weatherStatus}
                      </small>
                      <small>
                        天气数据来自{' '}
                        <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
                          Open-Meteo
                        </a>
                      </small>
                    </details>
                  </div>
                )}

                {placeOpen && (
                  <div className="extra-panel">
                    <label>
                      任务地点
                      <input
                        name="place"
                        maxLength={80}
                        placeholder="例如：实验楼 302"
                        value={place}
                        onChange={(e) => setPlace(e.target.value)}
                      />
                    </label>
                    <div className="presets">
                      {EXTRA_PRESETS.place.map((choice) => (
                        <button
                          key={choice}
                          type="button"
                          aria-pressed={place === choice}
                          onClick={() => setPlace(choice)}
                        >
                          {choice}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </details>

            <details id="appearanceOptions">
              <summary>
                <Icon name="palette" />
                外观设置
              </summary>
              <div className="option-body">
                <label>
                  卡片版式
                  <select
                    name="edition"
                    value={edition}
                    onChange={(e) => setEdition(e.target.value as CardEdition)}
                  >
                    {(Object.entries(EDITIONS) as Array<[CardEdition, string]>).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>

                <fieldset>
                  <legend>卡片配色</legend>
                  <div className="swatches">
                    {(Object.entries(THEMES) as Array<[CardTheme, (typeof THEMES)[CardTheme]]>).map(
                      ([key, palette]) => {
                        const done = Boolean(card?.completed);
                        return (
                          <button
                            key={key}
                            type="button"
                            className="swatch"
                            title={palette.name}
                            aria-label={palette.name}
                            aria-pressed={key === theme}
                            style={
                              {
                                '--sample': done ? palette.dark : palette.light,
                                color: done ? palette.foil : palette.ink,
                              } as React.CSSProperties
                            }
                            onClick={() => setTheme(key)}
                          >
                            <Icon name="check" />
                          </button>
                        );
                      },
                    )}
                  </div>
                </fieldset>

                <label>
                  卡面线纹
                  <select
                    name="pattern"
                    value={pattern}
                    onChange={(e) => setPattern(e.target.value as CardPattern)}
                  >
                    {(Object.entries(PATTERNS) as Array<[CardPattern, string]>).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </details>
          </div>

          <p id="formError" role="alert">
            {formError}
          </p>
        </div>

        <div className={`dialog-foot${card ? ' dialog-foot-split' : ''}`}>
          {card && (
            <div className="dialog-foot-group">
              {card.completed && onUncomplete && (
                <button type="button" className="outline" onClick={() => onUncomplete(card.id)}>
                  <Icon name="undo" />
                  撤销完成
                </button>
              )}
              {onDelete && (
                <button type="button" className="danger" onClick={() => onDelete(card.id)}>
                  <Icon name="trash" />
                  删除
                </button>
              )}
            </div>
          )}
          <div className="dialog-foot-group">
            <button type="button" className="outline" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="primary">
              保存卡片
            </button>
            {card && !card.completed && <>
              <button type="submit" className="outline" value="tomorrow">推迟到明天</button>
              <button type="submit" className="outline" value="nextWeek">推迟到下周</button>
            </>}
          </div>
        </div>

      </form>
    </dialog>
  );
}

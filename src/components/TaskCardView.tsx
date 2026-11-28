'use client';

import { memo, type CSSProperties } from 'react';
import {
  anchorOf,
  isDateOnly,
  localStamp,
  mdOf,
  scheduleText,
  shortStamp,
  weekdayOf,
} from '@/domain/schedule';
import type { TaskCard } from '@/domain/schemas';
import { computeCardPaint } from '@/lib/art';
import { Icon } from './Icons';

interface TaskCardViewProps {
  card: TaskCard;
  front: boolean;
  pos?: number;
  behind?: number;
  showGrip?: boolean;
  overdue?: boolean;
  preview?: boolean;
}

function sizePreview(node: HTMLSpanElement | null) {
  if (!node || CSS.supports('transform', 'scale(calc(100cqw / 360px))')) return;
  const observer = new ResizeObserver(([entry]) => {
    if (entry) node.style.setProperty('--preview-scale', String(entry.contentRect.width / 360));
  });
  observer.observe(node);
  return () => observer.disconnect();
}

export const TaskCardView = memo(function TaskCardView({
  card,
  front,
  pos = 0,
  behind = 0,
  showGrip = false,
  overdue = false,
  preview = false,
}: TaskCardViewProps) {
  const paint = computeCardPaint(card);
  const stamp = anchorOf(card);
  const day = weekdayOf(stamp);
  const date = mdOf(stamp);
  const time = stamp.slice(11, 16);
  const faceDate = card.deadline ?? stamp;
  const dateCard = isDateOnly(card.deadline);
  const dueTime = card.deadline && !dateCard ? card.deadline.slice(11, 16) : '';
  const heading = dateCard ? '截止日期 · 当天截止' : '截止时间';
  const readout = dateCard && card.deadline ? mdOf(card.deadline) : dueTime || '未设置';
  const finishDate = card.completed ? shortStamp(localStamp(new Date(card.completed))) : '';

  let dueMark: string | undefined;
  if (dueTime) {
    const [hourStr, minStr] = dueTime.split(':');
    const hour = Number(hourStr ?? 0);
    const minute = Number(minStr ?? 0);
    dueMark = `${((hour * 60 + minute) / 1440) * 100}%`;
  }

  const cardStyle = {
    '--card-bg': paint.bg,
    '--card-ink': paint.ink,
    '--card-stroke': paint.stroke,
    '--time-ink': paint.foil,
    '--time-base': paint.dark,
    '--tint': paint.light,
    '--finish-light': paint.stops.light,
    '--finish-mid': paint.stops.mid,
    '--finish-end': paint.stops.end,
    '--finish-deep': paint.stops.deep,
    '--finish-glint': paint.stops.glint,
    '--pos': pos,
    '--behind': behind,
    ...(dueMark ? { '--due-mark': dueMark } : {}),
    zIndex: pos + 1,
  } as CSSProperties;

  const extras: Array<{ key: 'mood' | 'weather' | 'place'; label: string; value: string }> = [];
  if (card.mood) extras.push({ key: 'mood', label: '心情', value: card.mood });
  if (card.weather) extras.push({ key: 'weather', label: '天气', value: card.weather });
  if (card.place) extras.push({ key: 'place', label: '地点', value: card.place });

  const className = `task${front ? ' front' : ''}${card.completed ? ' finished' : ''}`;
  const artBg = paint.art ? { backgroundImage: `url(${paint.art})` } : undefined;

  const innerContent = (
    <>
      <span className="edge" aria-hidden={front}>
        <span className="edge-date">{date}</span>
        <b>{day}</b>
        <time>
          {time}
          {card.start ? '' : ' 截止'}
        </time>
        <span className="mini-rule" />
        <span className="edge-title">{card.title}</span>
      </span>

      <span className="face" aria-hidden={!front}>
        {paint.edition === 'foil' && <span className="foil-wrap" aria-hidden="true" />}

        <span className="card-head">
          <time>
            {weekdayOf(faceDate)} · {mdOf(faceDate)}
          </time>
          {card.start && <span className="start-summary">开始 {shortStamp(card.start)}</span>}
        </span>

        <span className="time-panel">
          <span className="art" style={artBg} />
          <span className="time-label">
            {heading}{overdue && <span className="overdue-mark">已逾期</span>}
          </span>
          <span className={`big-time${card.deadline ? '' : ' no-deadline'}`}>{readout}</span>
          {dueTime && (
            <span className="day-scale" aria-hidden="true">
              <span className="ruler">
                <i />
              </span>
            </span>
          )}
        </span>

        <span className="paper-panel">
          <strong className="card-title">{card.title}</strong>
          <span className="card-body">{card.body}</span>
        </span>

        <span className="card-foot">
          {finishDate && <span className="finish-time">完成 {finishDate}</span>}
          {extras.length > 0 && (
            <span className="card-context">
              {extras.map((item) => (
                <span
                  key={item.key}
                  className="context-item"
                  data-extra={item.key}
                  title={`${item.label}：${item.value}`}
                >
                  <Icon name={item.key} />
                  <span>{item.value}</span>
                </span>
              ))}
            </span>
          )}
        </span>

        {paint.edition === 'ticket' && (
          <span className="ticket-stub">
            <span className="stub-month">{Number(faceDate.slice(5, 7))} 月</span>
            <strong>{faceDate.slice(8, 10)}</strong>
            <span className="stub-week">{weekdayOf(faceDate)}</span>
            <span className="stub-art" aria-hidden="true" style={card.completed ? artBg : undefined} />
            <span className="stub-number">No. {String(card.serial).padStart(3, '0')}</span>
          </span>
        )}
      </span>

      {front && !preview && <span className="card-light" aria-hidden="true" />}
      <span className="progress" />
      {showGrip && <span className="sort-grip" title="拖动这张卡" aria-hidden="true" />}
    </>
  );

  if (preview) {
    return (
      <span ref={sizePreview} className="preset-preview" aria-hidden="true">
        <span className={className} data-edition={paint.edition} data-pattern={card.look.pattern} style={cardStyle}>
          {innerContent}
        </span>
      </span>
    );
  }

  return (
    <button
      type="button"
      className={className}
      data-id={card.id}
      data-edition={paint.edition}
      data-pattern={card.look.pattern}
      aria-label={`${card.title}，${weekdayOf(faceDate)}，${overdue ? '已逾期，' : ''}${scheduleText(card)}，${front ? '查看或编辑' : '抽到前面'}`}
      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
      title={`${card.title} · ${front ? '轻点编辑' : '轻点抽卡'}${card.completed ? '' : ' · 长按完成'}`}
      style={cardStyle}
    >
      {innerContent}
    </button>
  );
});

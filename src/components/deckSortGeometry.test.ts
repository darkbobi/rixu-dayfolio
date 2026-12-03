import { describe, expect, it } from 'vitest';
import { sortTarget, type SortGeometry } from './deckSortGeometry';

const box = (left: number, top: number, width: number, height: number) =>
  ({ left, top, right: left + width, bottom: top + height, width, height });

const layout: SortGeometry = {
  board: box(0, 80, 520, 900), viewport: box(0, 20, 600, 600), toolbar: box(0, 20, 520, 48),
  initialScroll: 50, maxScroll: 400,
  lanes: [
    { column: 0, box: box(0, 80, 240, 900), groups: [
      { key: 'pile', box: box(0, 80, 240, 240), cards: [
        { id: 'back', front: false, box: box(5, 125, 230, 145), edgeHeight: 45 },
        { id: 'front', front: true, box: box(0, 170, 240, 150), edgeHeight: 0 },
      ] },
    ] },
    { column: 1, box: box(280, 80, 240, 900), groups: [] },
  ],
};

describe('拖拽快照命中', () => {
  it('重叠区命中前卡，后卡只标出露出的边缘', () => {
    expect(sortTarget(layout, 50, 80, 185, 'pile', 'back', false)?.instruction).toEqual({
      mode: 'insert', key: 'pile', targetId: 'front', after: true,
    });
    expect(sortTarget(layout, 50, 80, 150, 'pile', 'front', false)).toMatchObject({
      top: 125, height: 45, instruction: { targetId: 'back', after: false },
    });
    expect(sortTarget(layout, 50, 80, 185, 'pile', 'front', false)).toBeNull();
  });

  it('滚动后在相同内容位置命中，固定标记跟随视口，工具栏和视口外不能落牌', () => {
    expect(sortTarget(layout, 120, 80, 115, 'elsewhere', 'other', false)).toMatchObject({
      top: 100, height: 150, instruction: { targetId: 'front', after: true },
    });
    expect(sortTarget(layout, 200, 80, 35, 'elsewhere', 'other', false)).toBeNull();
    expect(sortTarget(layout, 50, 80, 700, 'elsewhere', 'other', false)).toBeNull();
  });

  it('列间空隙选择最近列，允许拖往空列，禁止整摞放到自己上面', () => {
    expect(sortTarget(layout, 50, 278, 200, 'pile', 'front', true)).toMatchObject({
      left: 280, top: 100, instruction: { mode: 'place', whole: true, column: 1, after: false },
    });
    expect(sortTarget(layout, 50, 80, 300, 'pile', 'front', true)).toBeNull();
  });

  it('拖整摞时以上下半区决定前后，列尾独立落位', () => {
    expect(sortTarget(layout, 50, 80, 160, 'other', 'source', true)).toMatchObject({
      top: 82, height: 0, instruction: { mode: 'place', column: 0, key: 'pile', whole: true, after: false },
    });
    expect(sortTarget(layout, 50, 80, 270, 'other', 'source', true)).toMatchObject({
      top: 326, instruction: { mode: 'place', key: 'pile', after: true },
    });
    expect(sortTarget(layout, 50, 80, 350, 'pile', 'back', false)).toMatchObject({
      top: 327, instruction: { mode: 'place', column: 0, whole: false },
    });
  });

  it('单卡顶部留作独立放置区，下方可合并，原位放回不产生指令', () => {
    const single: SortGeometry = { ...layout, lanes: [{
      column: 0, box: layout.board, groups: [{ key: 'single', box: box(0, 80, 240, 195),
        cards: [{ id: 'only', front: true, box: box(0, 125, 240, 150), edgeHeight: 0 }] }],
    }] };
    expect(sortTarget(single, 50, 90, 142, 'other', 'source', false)?.instruction.mode).toBe('place');
    expect(sortTarget(single, 50, 90, 143, 'other', 'source', false)?.instruction).toEqual({
      mode: 'insert', key: 'single', targetId: 'only', after: true,
    });
    expect(sortTarget(single, 50, 90, 142, 'single', 'only', false)).toBeNull();
  });
});

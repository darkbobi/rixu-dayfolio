import { expect, it, vi } from 'vitest';
import { LocalStorageRepository } from './localRepository';

it('exports only raw Rixu entries, preserving malformed and empty values', () => {
  const records = new Map([
    ['rixu.workbench.v1', '{broken'],
    ['rixu.look-presets.v1', ''],
    ['rixu.future-key', '  data  '],
    ['other-app', 'private'],
  ]);
  vi.stubGlobal('window', { localStorage: {
    length: records.size,
    key: (index: number) => [...records.keys()][index] ?? null,
    getItem: (key: string) => records.get(key) ?? null,
  } });
  try {
    expect(new LocalStorageRepository().readRawEntries()).toEqual({
      'rixu.workbench.v1': '{broken',
      'rixu.look-presets.v1': '',
      'rixu.future-key': '  data  ',
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

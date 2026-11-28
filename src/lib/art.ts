import { GRADIENT_STOPS, THEMES } from '@/domain/constants';
import { editionOf } from '@/domain/schedule';
import type { CardEdition, TaskCard } from '@/domain/schemas';

let grainUrl: string | undefined;

export function paperGrain(): string {
  if (grainUrl !== undefined) return grainUrl;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const image = ctx.createImageData(96, 96);
  for (let i = 0; i < image.data.length; i += 4) {
    const shade = Math.random() < 0.5 ? 32 : 248;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = shade;
    image.data[i + 3] = Math.floor(Math.random() * 150);
  }
  ctx.putImageData(image, 0, 0);
  grainUrl = canvas.toDataURL('image/png');
  return grainUrl;
}

export interface CardPaint {
  bg: string;
  ink: string;
  stroke: string;
  dark: string;
  foil: string;
  light: string;
  art: string;
  edition: CardEdition;
  stops: (typeof GRADIENT_STOPS)[TaskCard['look']['theme']];
}

export function plateUrl(look: TaskCard['look'], done: boolean): string {
  const edition = editionOf(look);
  const plate = done ? 'pressed' : edition === 'gilt' || edition === 'glass' ? edition : look.theme;
  return `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/plates/${plate}-${look.pattern}.png`;
}

export function computeCardPaint(card: Pick<TaskCard, 'look' | 'completed'>): CardPaint {
  const palette = THEMES[card.look.theme];
  const stops = GRADIENT_STOPS[card.look.theme];
  const done = Boolean(card.completed);
  const edition = editionOf(card.look);
  const art = plateUrl(card.look, done);

  return {
    bg: done ? palette.dark : palette.light,
    ink: done ? palette.foil : palette.ink,
    stroke: done ? palette.dark : palette.stroke,
    dark: palette.dark,
    foil: palette.foil,
    light: palette.light,
    art,
    edition,
    stops,
  };
}

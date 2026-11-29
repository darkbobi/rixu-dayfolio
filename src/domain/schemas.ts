import { z } from 'zod';

export const TaskStatusSchema = z.enum(['active', 'late', 'done']);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export const CardThemeSchema = z.enum(['amber', 'sage', 'lilac', 'coral', 'blue', 'cream']);
export type CardTheme = z.infer<typeof CardThemeSchema>;

export const CardPatternSchema = z.enum(['orbit', 'terrain', 'bloom']);
export type CardPattern = z.infer<typeof CardPatternSchema>;

export const CardEditionSchema = z.enum(['gilt', 'glass', 'relief', 'grid', 'ticket', 'foil']);
export type CardEdition = z.infer<typeof CardEditionSchema>;

export const CardLookSchema = z.object({
  theme: CardThemeSchema,
  pattern: CardPatternSchema,
  edition: CardEditionSchema.optional(),
});
export type CardLook = z.infer<typeof CardLookSchema>;

export const CardLayoutSchema = z.object({
  page: TaskStatusSchema,
  pile: z.string().min(1),
  name: z.string().trim().max(40).optional(),
  rank: z.number().int().min(0),
  column: z.union([z.literal(0), z.literal(1)]).optional(),
});
export type CardLayout = z.infer<typeof CardLayoutSchema>;

export const LegacyTaskCardSchema = z.object({
  id: z.string().min(1),
  serial: z.number().int().min(1),
  title: z.string().min(1).max(100),
  start: z.string().nullable().optional(),
  deadline: z.string().nullable().optional(),
  body: z.string().optional(),
  mood: z.string().max(32).optional(),
  weather: z.string().max(80).optional(),
  weatherDay: z.string().optional(),
  place: z.string().max(80).optional(),
  look: CardLookSchema,
  layout: CardLayoutSchema.optional(),
  completed: z.string().nullable().optional(),
});

export const TaskCardSchema = z.object({
  id: z.string().min(1),
  serial: z.number().int().min(1),
  title: z.string().min(1).max(100),
  start: z.string().nullable(),
  deadline: z.string().nullable(),
  body: z.string(),
  mood: z.string().max(32).optional(),
  weather: z.string().max(80).optional(),
  weatherDay: z.string().optional(),
  place: z.string().max(80).optional(),
  look: CardLookSchema,
  layout: CardLayoutSchema.optional(),
  completed: z.string().nullable(),
  // Cloud-sync ready metadata
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  deletedAt: z.string().nullable(),
  schemaVersion: z.number().int().min(1),
});
export type TaskCard = z.infer<typeof TaskCardSchema>;

export type WorkspaceKind = 'personal' | 'sample';

export const BackupPayloadSchema = z.object({
  app: z.literal('rixu-dayfolio'),
  schemaVersion: z.number().int().min(1),
  exportedAt: z.string().min(1),
  cards: z.array(TaskCardSchema),
});
export type BackupPayload = z.infer<typeof BackupPayloadSchema>;

export type PlacementInstruction =
  | {
      mode: 'insert';
      key: string;
      targetId: string;
      after: boolean;
    }
  | {
      mode: 'place';
      key?: string;
      column?: 0 | 1;
      whole: boolean;
      after?: boolean;
    };

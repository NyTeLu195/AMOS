/** DTOs of Amos.Modules.Heroes (HeroReadModel.cs, HeroService.cs, Sync/HeroSyncService.cs). */

export type ValueSource = 'Synced' | 'Manual';
export const HERO_STATUSES = ['Active', 'Inactive'] as const;
export type HeroStatus = (typeof HERO_STATUSES)[number];
/** HeroLane enum, in display order. */
export const HERO_LANES = ['DarkSlayerLane', 'Jungle', 'MidLane', 'DragonLane', 'Support'] as const;
export type HeroLane = (typeof HERO_LANES)[number];
export const HERO_ASSET_TYPES = ['Avatar', 'SplashArt'] as const;
export type HeroAssetType = (typeof HERO_ASSET_TYPES)[number];

export interface HeroLocalizedNameDto {
  languageCode: string;
  name: string;
  valueSource: ValueSource;
}

export interface HeroClassRefDto {
  id: string;
  code: string;
  name: string;
}

export interface HeroPositionDto {
  position: HeroLane;
  isPrimary: boolean;
  valueSource: ValueSource;
}

export interface HeroAssetRefDto {
  assetId: string;
  /** Relative public URL (/api/hero-assets/{id}), usable directly in <img src>. */
  url: string;
  contentHash: string;
  valueSource: ValueSource;
}

export interface HeroDto {
  id: string;
  code: string;
  defaultName: string;
  defaultNameSource: ValueSource;
  localizedNames: HeroLocalizedNameDto[];
  classes: HeroClassRefDto[];
  positions: HeroPositionDto[];
  status: HeroStatus;
  inactiveReason: string | null;
  avatarAssetId: string | null;
  avatarUrl: string | null;
  splashArtAssetId: string | null;
  splashArtUrl: string | null;
  avatar: HeroAssetRefDto | null;
  splashArt: HeroAssetRefDto | null;
  updatedAt: string;
  /** Hero id of the game server (105 = Toro) used in its exports; null = not linked. */
  gameHeroId: number | null;
}

export interface HeroClassDto {
  id: string;
  code: string;
  sourceTypeId: string;
  name: string;
  iconAssetId: string | null;
  iconUrl: string | null;
}

export interface SetHeroNamesRequest {
  /** Language → name; null/blank removes the manual name for that language. */
  names: Record<string, string | null>;
  reason?: string | null;
}

export interface HeroPositionInput {
  position: HeroLane;
  isPrimary: boolean;
}

// ------------------------------------------------------------------ Synchronization

export const HERO_SYNC_RUN_STATUSES = ['Running', 'Succeeded', 'PartiallySucceeded', 'Failed'] as const;
export type HeroSyncRunStatus = (typeof HERO_SYNC_RUN_STATUSES)[number];
export const HERO_SYNC_ITEM_RESULTS = ['Created', 'Updated', 'Unchanged', 'Failed', 'Warning', 'MissingFromSource'] as const;
export type HeroSyncItemResult = (typeof HERO_SYNC_ITEM_RESULTS)[number];

export interface HeroSyncRunDto {
  id: string;
  sourceId: string;
  sourceCode: string;
  status: HeroSyncRunStatus;
  triggeredByUserId: string | null;
  correlationId: string | null;
  startedAt: string;
  finishedAt: string | null;
  totalReceived: number;
  created: number;
  updated: number;
  unchanged: number;
  failed: number;
  warnings: number;
  missingFromSource: number;
  assetsDownloaded: number;
  assetsFailed: number;
  failureCode: string | null;
  failureMessage: string | null;
}

export interface HeroSyncRunItemDto {
  id: string;
  externalId: string | null;
  heroId: string | null;
  heroCode: string | null;
  result: HeroSyncItemResult;
  /** JSON object { field: { old, new } } or null. */
  changedFields: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface HeroSyncCompletedEvent {
  runId: string;
  status: HeroSyncRunStatus;
}

export const HeroRealtimeEvents = {
  syncCompleted: 'heroSync.completed',
} as const;

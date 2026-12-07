import type { AreaRef, ItemDto, ItemStatus, PreMatchCard } from '@/features/prematch/types';

/** Statuses a reviewer can filter on (drafts never reach the review). */
export const REVIEW_STATUSES: ItemStatus[] = ['Pending', 'Approved', 'Rejected', 'Cancelled'];

const STATUS_RANK: Record<ItemStatus, number> = { Pending: 0, Approved: 1, Rejected: 2, Cancelled: 3, Draft: 4 };

/** Pending first (what the reviewer has to act on), then approved, rejected, cancelled; server order within a status. */
export function sortForReview(items: readonly ItemDto[]): ItemDto[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => STATUS_RANK[a.item.status] - STATUS_RANK[b.item.status] || a.index - b.index)
    .map((x) => x.item);
}

/** Approved for fewer areas than requested. */
export function isPartial(item: ItemDto): boolean {
  return item.status === 'Approved' && !!item.approvedAreaIds && item.approvedAreaIds.length < item.areas.length;
}

/** Areas an approved item may go to (all requested ones when the server sent no subset). */
export function approvedAreaIds(item: ItemDto): string[] {
  if (item.status !== 'Approved') return [];
  return item.approvedAreaIds ?? item.areas.map((a) => a.id);
}

/**
 * Areas of the match: the venue's areas in their order, then any other area an item refers to
 * (venue changed after the request, area removed from the venue…).
 */
export function matchAreas(match: PreMatchCard, items: readonly ItemDto[]): AreaRef[] {
  const result: AreaRef[] = [...(match.venue?.areas ?? [])];
  const seen = new Set(result.map((a) => a.id));
  for (const item of items)
    for (const area of item.areas)
      if (!seen.has(area.id)) {
        seen.add(area.id);
        result.push(area);
      }
  return result;
}

export interface ItemFilters {
  area: string;
  status: string;
  team: string;
}

export const NO_FILTERS: ItemFilters = { area: '', status: '', team: '' };

export function matchesFilters(item: ItemDto, f: ItemFilters): boolean {
  if (f.area && !item.areas.some((a) => a.id === f.area)) return false;
  if (f.status && item.status !== f.status) return false;
  if (f.team && item.teamId !== f.team) return false;
  return true;
}

/** Approved items allowed in an area. */
export function approvedForArea(items: readonly ItemDto[], areaId: string): ItemDto[] {
  return items.filter((i) => approvedAreaIds(i).includes(areaId));
}

/** Review actions are refused once the match is over. */
export function matchClosed(match: PreMatchCard): boolean {
  return match.status === 'Completed' || match.status === 'Cancelled';
}

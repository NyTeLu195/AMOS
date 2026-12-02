import type { TFunction } from 'i18next';
import type { ChangeRequestDto } from './types';

/** One row of the original-vs-proposed comparison. */
export interface DiffRow {
  key: string;
  label: string;
  before: string;
  after: string;
  changed: boolean;
}

export interface DiffNames {
  team: (id: string | null | undefined) => string;
  player: (id: string | null | undefined) => string;
  hero: (id: string | null | undefined) => string;
  penaltyParams: (type: string, p: Record<string, unknown> | null) => string;
  date: (iso: string | null | undefined) => string;
}

type Obj = Record<string, unknown>;

const asObj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const asArr = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);
const s = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));

function row(key: string, label: string, before: string, after: string): DiffRow {
  return { key, label, before, after, changed: before !== after };
}

/**
 * Type-aware comparison of OriginalData (captured by the server; null fields omitted) and ProposedData
 * (the payload the requester sent). Unknown shapes fall back to a flattened key/value comparison.
 */
export function diffRows(cr: ChangeRequestDto, t: TFunction, n: DiffNames): DiffRow[] {
  const o = asObj(cr.originalData);
  const p = asObj(cr.proposedData);
  const none = t('approvals.diff.none');
  const show = (v: string) => v || none;

  switch (cr.requestType) {
    case 'DraftEdit': {
      const before = new Map(asArr(o.slots).map((x) => [Number(x.actionOrder), x]));
      return asArr(p.slots).map((x) => {
        const order = Number(x.actionOrder);
        const b = before.get(order) ?? {};
        const fmt = (slot: Obj) => {
          const hero = n.hero(s(slot.heroId));
          const player = n.player(s(slot.playerId));
          return show(player ? `${hero} · ${player}` : hero);
        };
        return row(`slot-${order}`, t('approvals.diff.slot', { order }), fmt(b), fmt(x));
      });
    }
    case 'SideEdit':
      return [
        row('blue', t('approvals.sides.Blue'), show(n.team(s(o.blueTeamId))), show(n.team(s(p.blueTeamId)))),
        row('red', t('approvals.sides.Red'), show(n.team(s(o.redTeamId))), show(n.team(s(p.redTeamId)))),
      ];
    case 'LineupEdit': {
      const before = new Map(asArr(o.lineup).map((x) => [String(x.position), s(x.playerId)]));
      const rows = [row('team', t('approvals.payload.team'), show(n.team(s(o.teamId))), show(n.team(s(p.teamId))))];
      for (const x of asArr(p.lineup)) {
        const pos = String(x.position);
        rows.push(row(`pos-${pos}`, t(`approvals.positions.${pos}`, { defaultValue: pos }), show(n.player(before.get(pos))), show(n.player(s(x.playerId)))));
      }
      return rows;
    }
    case 'GameResultEdit':
      return [row('winner', t('approvals.payload.winner'), show(n.team(s(o.officialWinnerTeamId))), show(n.team(s(p.winnerTeamId))))];
    case 'MatchResultEdit':
      return [
        row('a', t('approvals.diff.scoreA'), show(s(o.teamAScore) ?? ''), show(s(p.teamAScore) ?? '')),
        row('b', t('approvals.diff.scoreB'), show(s(o.teamBScore) ?? ''), show(s(p.teamBScore) ?? '')),
        row('resultType', t('approvals.diff.resultType'), show(t(`approvals.resultTypes.${s(o.resultType) ?? 'Normal'}`)), t('approvals.resultTypes.Adjusted')),
      ];
    case 'ResultCancellation': {
      if (s(p.scope) === 'Match') {
        return [
          row('score', t('approvals.diff.officialScore'), `${s(o.teamAScore) ?? 0} – ${s(o.teamBScore) ?? 0}`, '0 – 0'),
          row('resultType', t('approvals.diff.resultType'), show(t(`approvals.resultTypes.${s(o.resultType) ?? 'Normal'}`)), t('approvals.resultTypes.Voided')),
        ];
      }
      return [
        row('winner', t('approvals.payload.winner'), show(n.team(s(o.officialWinnerTeamId))), none),
        row('status', t('approvals.diff.gameStatus'), show(t(`discipline.gameStatuses.${s(o.status) ?? ''}`, { defaultValue: s(o.status) ?? '' })), t('discipline.gameStatuses.NotPlayed')),
      ];
    }
    case 'RemakeCompletedGame': {
      const rows = [
        row('winner', t('approvals.payload.winner'), show(n.team(s(o.officialWinnerTeamId))), none),
        row('remake', t('approvals.payload.remakeType'), none, t(`approvals.remakeTypes.${s(p.type) ?? 'SameDraft'}`)),
      ];
      if (s(p.type) === 'Full') {
        rows.push(row('side', t('approvals.diff.teamASide'), none, t(`approvals.sides.${s(p.teamASide) ?? 'Blue'}`)));
        for (const [key, list] of [
          ['A', p.teamALineup],
          ['B', p.teamBLineup],
        ] as const) {
          rows.push(
            row(
              `lineup-${key}`,
              t('approvals.diff.lineupTeam', { team: key }),
              none,
              asArr(list)
                .map((x) => n.player(s(x.playerId)))
                .join(', '),
            ),
          );
        }
      }
      return rows;
    }
    case 'PenaltyEdit': {
      let before: Obj = {};
      try {
        before = typeof o.parametersJson === 'string' ? asObj(JSON.parse(o.parametersJson)) : asObj(o.parameters);
      } catch {
        before = {};
      }
      const after = asObj(p.parameters);
      const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).filter(
        (k) => !['matchId', 'gameId', 'stageId'].includes(k) && (s(before[k]) !== null || s(after[k]) !== null),
      );
      const rows = keys.map((k) => row(k, t(`approvals.diff.params.${k}`, { defaultValue: k }), show(s(before[k]) ?? ''), show(s(after[k]) ?? '')));
      rows.push(row('expiredAt', t('discipline.penalties.fields.expiredAt'), show(n.date(s(o.expiredAt))), show(n.date(s(p.expiredAt)))));
      return rows;
    }
    default:
      return genericRows(o, p, none);
  }
}

function flatten(v: unknown, prefix: string, out: Map<string, string>) {
  if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v as Obj)) flatten(x, prefix ? `${prefix}.${k}` : k, out);
  } else if (v !== null && v !== undefined) {
    out.set(prefix, String(v));
  }
}

function genericRows(o: Obj, p: Obj, none: string): DiffRow[] {
  const a = new Map<string, string>();
  const b = new Map<string, string>();
  flatten(o, '', a);
  flatten(p, '', b);
  return Array.from(new Set([...a.keys(), ...b.keys()])).map((k) => row(k, k, a.get(k) ?? none, b.get(k) ?? none));
}

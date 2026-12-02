import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Icon } from '@/components/ui';
import { useHeroCatalog, type HeroCatalog } from '../hooks';
import { useMatchLabels } from '../labels';
import { currentTurnOrder, isDraftHiddenForViewer, slotsOfSide, teamLogo, teamName } from '../selectors';
import type { DraftSide, DraftSlotView, Guid, LiveAttempt, MatchSummaryDto } from '../types';
import { SideBadge } from './Badges';
import { HeroAvatar } from './HeroAvatar';
import { TeamLogo } from './TeamLogo';

type TeamInfo = Pick<MatchSummaryDto, 'teamAId' | 'teamAName' | 'teamALogo' | 'teamBId' | 'teamBName' | 'teamBLogo'>;

export interface DraftBoardProps {
  /** Attempt whose draft is shown (e.g. `displayedAttempt(snapshot)`). */
  attempt: LiveAttempt | null | undefined;
  match: TeamInfo;
  /** player id → name for hero ↔ player mapping (e.g. `playerNames(snapshot)`). */
  playerNames?: Record<Guid, string>;
  /** Highlighted slot; default: first empty slot while the draft is being edited. Pass null to disable. */
  currentTurn?: number | null;
  /** Selected slot (editor use). */
  selectedOrder?: number | null;
  /** Makes slots clickable (Referee draft entry). Hidden / forfeited slots are not clickable. */
  onSlotClick?: (slot: DraftSlotView) => void;
  /** Show the action-order strip (default true). */
  showSequence?: boolean;
  /** Hero catalog to reuse; loaded internally when omitted. */
  catalog?: HeroCatalog;
  /** Extra header content (e.g. hidden-draft Countdown). */
  headerExtra?: ReactNode;
}

/**
 * Ban/Pick board for one attempt: Blue and Red columns with ban and pick slots, current-turn highlight,
 * hidden slots ("hidden until reveal"), forfeited bans, Warning Only flags (Referee) and hero ↔ player mapping.
 */
export function DraftBoard({
  attempt,
  match,
  playerNames,
  currentTurn,
  selectedOrder,
  onSlotClick,
  showSequence = true,
  catalog,
  headerExtra,
}: DraftBoardProps) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const own = useHeroCatalog({ enabled: !catalog });
  const heroes = catalog ?? own;

  if (!attempt) return <div className="subtle">{t('matches.draft.noDraft')}</div>;

  const turn = currentTurn === undefined ? currentTurnOrder(attempt) : currentTurn;
  const hiddenForViewer = isDraftHiddenForViewer(attempt);
  const warningCount = attempt.draft.reduce((n, s) => n + (s.warnings?.length ?? 0), 0);
  const sorted = [...attempt.draft].sort((a, b) => a.actionOrder - b.actionOrder);

  const renderSlot = (slot: DraftSlotView) => {
    const hero = heroes.get(slot.heroId);
    const isBan = slot.actionType === 'Ban';
    const classes = ['draft-slot', isBan ? 'draft-slot--ban' : 'draft-slot--pick'];
    if (slot.status === 'Empty') classes.push('draft-slot--empty');
    if (slot.status === 'Hidden') classes.push('draft-slot--hidden');
    if (slot.status === 'Forfeited') classes.push('draft-slot--forfeited');
    if (turn === slot.actionOrder) classes.push('draft-slot--turn');
    if (selectedOrder === slot.actionOrder) classes.push('draft-slot--selected');
    const warnings = slot.warnings ?? [];
    if (warnings.length > 0) classes.push('draft-slot--warning');

    let name: string;
    let sub: string | null = null;
    if (slot.status === 'Hidden') name = t('matches.draft.hidden');
    else if (slot.status === 'Forfeited') name = t('matches.draft.forfeited');
    else if (slot.status === 'Empty') name = turn === slot.actionOrder ? t('matches.draft.currentTurn') : t('matches.draft.empty');
    else name = hero?.name ?? t('matches.draft.unknownHero');
    if (!isBan && slot.playerId && slot.status === 'Entered') sub = playerNames?.[slot.playerId] ?? null;

    const title = [
      t('matches.draft.order', { order: slot.actionOrder }),
      labels.sideShort(slot.side),
      labels.actionType(slot.actionType),
      name,
      ...warnings.map((w) => t(`errors.${w}`, { defaultValue: w })),
    ].join(' · ');

    const content = (
      <>
        <span className="draft-slot__order">{slot.actionOrder}</span>
        {slot.status === 'Hidden' ? (
          <span className="hero-avatar" style={{ width: isBan ? 36 : 32, height: isBan ? 36 : 32 }}>
            <Icon name="eyeOff" size={14} />
          </span>
        ) : slot.status === 'Forfeited' ? (
          <span className="hero-avatar" style={{ width: isBan ? 36 : 32, height: isBan ? 36 : 32 }}>
            <Icon name="ban" size={14} />
          </span>
        ) : (
          <HeroAvatar hero={slot.status === 'Entered' ? hero : null} size={isBan ? 36 : 32} title={name} />
        )}
        <span className="draft-slot__body">
          <span className="draft-slot__name">{name}</span>
          {sub && <span className="draft-slot__sub">{t('matches.draft.player', { name: sub })}</span>}
        </span>
        {warnings.length > 0 && <Icon name="alert" size={14} className="draft-slot__warn" />}
      </>
    );
    const clickable = onSlotClick && slot.status !== 'Hidden' && slot.status !== 'Forfeited';
    return clickable ? (
      <button key={slot.actionOrder} type="button" className={classes.join(' ')} title={title} onClick={() => onSlotClick(slot)}>
        {content}
      </button>
    ) : (
      <div key={slot.actionOrder} className={classes.join(' ')} title={title}>
        {content}
      </div>
    );
  };

  const column = (side: DraftSide) => {
    const teamId = side === 'Blue' ? attempt.blueTeamId : attempt.redTeamId;
    const { bans, picks } = slotsOfSide(attempt.draft, side);
    const name = teamName(match, teamId);
    return (
      <div className={`draft-board__side draft-board__side--${side.toLowerCase()}`}>
        <div className="draft-board__header">
          <div className="row" style={{ minWidth: 0 }}>
            <TeamLogo src={teamLogo(match, teamId)} name={name} size={28} />
            <span className="draft-board__team" title={name}>
              {name}
            </span>
          </div>
          <SideBadge side={side} long />
        </div>
        <div className="draft-board__label">{t('matches.draft.bans')}</div>
        <div className="draft-board__bans">{bans.length > 0 ? bans.map(renderSlot) : <span className="subtle">—</span>}</div>
        <div className="draft-board__label">{t('matches.draft.picks')}</div>
        <div className="draft-board__picks">{picks.map(renderSlot)}</div>
      </div>
    );
  };

  return (
    <div className="stack-sm">
      <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
        <Badge tone={attempt.draftStatus === 'Saved' ? 'success' : 'info'}>{labels.draftStatus(attempt.draftStatus)}</Badge>
        {attempt.isHiddenDraft && (
          <Badge tone={attempt.hiddenDraftRevealed ? 'success' : 'warning'}>
            {t('matches.draft.hiddenDraft')}
            {attempt.hiddenDraftRevealed ? ` · ${t('matches.draft.revealed')}` : ''}
          </Badge>
        )}
        {attempt.allowMirrorPick && <Badge tone="info">{t('matches.draft.mirrorAllowed')}</Badge>}
        {attempt.ignoreGlobalBanPick && <Badge tone="info">{t('matches.draft.globalIgnored')}</Badge>}
        {attempt.remake && <Badge tone="warning">{labels.remakeType(attempt.remake)}</Badge>}
        {attempt.attemptNumber > 1 && <Badge>{t('matches.attemptNumber', { number: attempt.attemptNumber })}</Badge>}
        {warningCount > 0 && (
          <Badge tone="warning">
            {t('matches.draft.warnings')}: {warningCount}
          </Badge>
        )}
        {headerExtra}
      </div>
      {hiddenForViewer && <Alert tone="info">{t('matches.draft.hiddenNotice')}</Alert>}
      <div className="draft-board">
        {column('Blue')}
        {column('Red')}
      </div>
      {showSequence && sorted.length > 0 && (
        <div className="draft-sequence" aria-hidden="true">
          {sorted.map((s) => (
            <span
              key={s.actionOrder}
              className={[
                'draft-sequence__step',
                `draft-sequence__step--${s.side.toLowerCase()}`,
                s.actionType === 'Ban' ? 'draft-sequence__step--ban' : '',
                s.status === 'Entered' || s.status === 'Forfeited' ? 'draft-sequence__step--done' : '',
                turn === s.actionOrder ? 'draft-sequence__step--turn' : '',
              ].join(' ')}
              title={`${t('matches.draft.phase', { phase: s.phase })} · ${labels.sideShort(s.side)} · ${labels.actionType(s.actionType)}`}
            >
              {s.actionOrder}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

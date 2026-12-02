import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Card, useToast } from '@/components/ui';
import {
  Countdown,
  LineupView,
  SideBadge,
  lineupSubstitutions,
  matchesApi,
  sideOf,
  teamName,
  useMatchCommand,
  type Guid,
  type LiveSnapshot,
  type PendingOverrideView,
} from '@/features/matches';
import { useErrorText } from '@/i18n/helpers';
import { PasswordDialog } from './PasswordDialog';

export interface OverridePanelProps {
  snapshot: LiveSnapshot;
  teamId: Guid;
  receivedAt: number;
  canAct: boolean;
  /** player id → name (snapshot lineups + own roster). The opponent's roster is not visible to a Team account. */
  playerNames: Record<Guid, string>;
}

/**
 * Referee Override Case 2 (§27.2): after a team confirmed, the Referee proposes a change; the opposing team must
 * Accept or Reject (password when `settings.overridePasswordConfirmation`). The target team only sees the status.
 */
export function OverridePanel({ snapshot, teamId, receivedAt, canAct, playerNames }: OverridePanelProps) {
  const pending = snapshot.pendingOverrides.filter((o) => o.canRespond || o.targetTeamId === teamId || o.opponentTeamId === teamId);
  if (pending.length === 0) return null;
  return (
    <>
      {pending.map((o) => (
        <OverrideCard key={o.id} snapshot={snapshot} override={o} teamId={teamId} receivedAt={receivedAt} canAct={canAct} names={playerNames} />
      ))}
    </>
  );
}

function OverrideCard({
  snapshot,
  override: o,
  teamId,
  receivedAt,
  canAct,
  names,
}: {
  snapshot: LiveSnapshot;
  override: PendingOverrideView;
  teamId: Guid;
  receivedAt: number;
  canAct: boolean;
  names: Record<Guid, string>;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const errorText = useErrorText();
  const match = snapshot.match;
  const [dialog, setDialog] = useState<'accept' | 'reject' | null>(null);
  const requirePassword = snapshot.settings?.overridePasswordConfirmation ?? true;
  const game = snapshot.games.find((g) => g.id === o.gameId);
  const target = teamName(match, o.targetTeamId);

  const accept = useMatchCommand(match.id, (body: { password: string | null; note: string | null }) => matchesApi.acceptOverride(o.id, body));
  const reject = useMatchCommand(match.id, (body: { password: string | null; note: string | null }) => matchesApi.rejectOverride(o.id, body));

  const prevSide = sideOf(o.previous, o.targetTeamId);
  const nextSide = sideOf(o.proposed, o.targetTeamId);
  const sideChanged = prevSide !== nextSide;
  const changedIds = o.proposed.lineup.filter((e) => !o.previous.lineup.some((p) => p.playerId === e.playerId && p.position === e.position)).map((e) => e.playerId);
  const replacements = Object.fromEntries(
    Object.entries(lineupSubstitutions(o.previous.lineup, o.proposed.lineup)).map(([inId, outId]) => [inId, names[outId] ?? '?']),
  );
  const mustRespond = o.canRespond && canAct;

  return (
    <Card
      title={t('teamWorkspace.override.title', { number: game?.gameNumber ?? '?' })}
      subtitle={t('teamWorkspace.override.subtitle', { team: target })}
      actions={<Badge tone="warning">{t('matches.overrideStatus.Pending')}</Badge>}
    >
      <div className="stack">
        {mustRespond ? (
          <Alert tone="warning">{t('teamWorkspace.override.mustRespond', { team: target })}</Alert>
        ) : o.targetTeamId === teamId ? (
          <Alert tone="info">{t('teamWorkspace.override.targetInfo', { team: teamName(match, o.opponentTeamId) })}</Alert>
        ) : null}
        <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}>
          <Countdown timer={o.timer} receivedAt={receivedAt} label={t('teamWorkspace.override.timeLeft')} showBar />
        </div>
        <dl className="kv">
          <dt>{t('teamWorkspace.override.reason')}</dt>
          <dd>{o.reason}</dd>
        </dl>
        <div className="grid-2 tw-override-compare">
          <div className="stack-sm">
            <h3 className="tw-section-title">{t('teamWorkspace.override.previous')}</h3>
            <div className="row">
              <span className="muted">{t('teamWorkspace.override.sideOf', { team: target })}</span>
              <SideBadge side={prevSide} long />
            </div>
            <LineupView lineup={o.previous.lineup} playerNames={names} />
          </div>
          <div className="stack-sm">
            <h3 className="tw-section-title">{t('teamWorkspace.override.proposed')}</h3>
            <div className="row">
              <span className="muted">{t('teamWorkspace.override.sideOf', { team: target })}</span>
              <SideBadge side={nextSide} long />
              {sideChanged && <Badge tone="warning">{t('teamWorkspace.override.changed')}</Badge>}
            </div>
            <LineupView lineup={o.proposed.lineup} playerNames={names} highlightPlayerIds={changedIds} replacements={replacements} />
          </div>
        </div>
        {mustRespond && (
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button variant="danger" icon="x" onClick={() => setDialog('reject')}>
              {t('teamWorkspace.override.reject')}
            </Button>
            <Button variant="primary" icon="check" onClick={() => setDialog('accept')}>
              {t('teamWorkspace.override.accept')}
            </Button>
          </div>
        )}
      </div>

      <PasswordDialog
        open={dialog !== null}
        title={dialog === 'reject' ? t('teamWorkspace.override.rejectTitle') : t('teamWorkspace.override.acceptTitle')}
        message={dialog === 'reject' ? t('teamWorkspace.override.rejectMessage', { team: target }) : t('teamWorkspace.override.acceptMessage', { team: target })}
        confirmLabel={dialog === 'reject' ? t('teamWorkspace.override.reject') : t('teamWorkspace.override.accept')}
        tone={dialog === 'reject' ? 'danger' : 'primary'}
        requirePassword={requirePassword}
        withNote
        onClose={() => setDialog(null)}
        onFailed={(e) => toast.error(errorText(e))}
        onSubmit={async (password, note) => {
          const body = { password: requirePassword ? password : null, note: note || null };
          if (dialog === 'reject') {
            await reject.mutateAsync(body);
            toast.info(t('teamWorkspace.override.rejected'));
          } else {
            await accept.mutateAsync(body);
            toast.success(t('teamWorkspace.override.accepted'));
          }
        }}
      />
    </Card>
  );
}

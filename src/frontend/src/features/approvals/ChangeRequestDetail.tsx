import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, ConfirmDialog, LoadingState, Modal, TextArea, useToast, type BadgeTone } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useMatch, useMatchLive, useRoster } from '@/features/discipline/api';
import { EvidenceList } from '@/features/discipline/components/EvidenceField';
import { useParamsSummary } from '@/features/discipline/components/PenaltyParamsEditor';
import { useDateFormat, useNameLookup } from '@/features/discipline/utils';
import { useErrorText } from '@/i18n/helpers';
import { ApiError } from '@/lib/api/errors';
import { Permissions } from '@/lib/auth/permissions';
import { approvalsApi, useChangeRequestMutation, useHeroNames } from './api';
import { diffRows } from './diff';
import { teamName } from './forms/PayloadForms';
import type { ChangeRequestDto, ChangeRequestStatus } from './types';

export const STATUS_TONE: Record<ChangeRequestStatus, BadgeTone> = {
  Pending: 'warning',
  Approved: 'info',
  Rejected: 'neutral',
  Cancelled: 'neutral',
  Applied: 'success',
  ApplyFailed: 'danger',
};

/** Detail of a change request: original vs proposed values, impact, history and review actions (§28). */
export function ChangeRequestDetail({ request, onClose }: { request: ChangeRequestDto | null; onClose: () => void }) {
  if (!request) return null;
  return <DetailBody request={request} onClose={onClose} />;
}

function DetailBody({ request: cr, onClose }: { request: ChangeRequestDto; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const errorText = useErrorText();
  const codeText = (code: string | null) => errorText(new ApiError(422, code ?? 'UNKNOWN_ERROR'));
  const date = useDateFormat();
  const { hasPermission, me } = useAuth();
  const canReview = hasPermission(Permissions.ChangeRequestsReview);
  const match = useMatch(cr.matchId);
  const live = useMatchLive(cr.matchId);
  const roster = useRoster(match.data?.seasonId);
  const names = useNameLookup(match.data?.seasonId);
  const heroes = useHeroNames(cr.requestType === 'DraftEdit');
  const summary = useParamsSummary();
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null);
  const [notes, setNotes] = useState('');
  const [notesTouched, setNotesTouched] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [cancelling, setCancelling] = useState(false);

  const approve = useChangeRequestMutation(({ id, notes }: { id: string; notes: string | null }) => approvalsApi.approve(id, notes));
  const reject = useChangeRequestMutation(({ id, notes }: { id: string; notes: string }) => approvalsApi.reject(id, notes));
  const cancel = useChangeRequestMutation((id: string) => approvalsApi.cancel(id));
  const busy = approve.isPending || reject.isPending;

  const game = live.data?.games.find((g) => g.id === cr.gameId);
  const playerNames = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of roster.data ?? []) m.set(r.playerId, r.inGameName);
    for (const g of live.data?.games ?? [])
      for (const a of g.attempts) for (const list of Object.values(a.lineups ?? {})) for (const l of list) if (!m.has(l.playerId)) m.set(l.playerId, l.playerName);
    return m;
  }, [roster.data, live.data]);

  const rows = diffRows(cr, t, {
    team: (id) => teamName(match.data, id),
    player: (id) => (id ? (playerNames.get(id) ?? id.slice(0, 8)) : ''),
    hero: heroes.name,
    penaltyParams: (type, p) => summary(type, p as never),
    date: (iso) => (iso ? date(iso) : ''),
  });

  const pending = cr.status === 'Pending';
  const canCancel = pending && (cr.requestedBy === me?.id || canReview);
  const notesMissing = decision === 'reject' && !notes.trim();

  const decide = async () => {
    setNotesTouched(true);
    if (!decision || notesMissing || busy) return;
    setError(null);
    try {
      const result =
        decision === 'approve'
          ? await approve.mutateAsync({ id: cr.id, notes: notes.trim() || null })
          : await reject.mutateAsync({ id: cr.id, notes: notes.trim() });
      if (result.status === 'Applied') toast.success(t('approvals.review.applied'));
      else if (result.status === 'ApplyFailed') toast.error(t('approvals.review.applyFailed', { error: codeText(result.applyError) }));
      else toast.success(t('approvals.review.rejected'));
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  const impact = cr.impact;
  const timeline: { key: string; label: string; at: string | null; by: string | null; note?: string | null; tone: BadgeTone }[] = [
    { key: 'requested', label: cr.isDirectEdit ? t('approvals.history.directEdit') : t('approvals.history.requested'), at: cr.requestedAt, by: cr.requestedBy, note: cr.reason, tone: 'info' },
  ];
  if (!cr.isDirectEdit && cr.reviewedAt)
    timeline.push({
      key: 'reviewed',
      label: cr.status === 'Rejected' ? t('approvals.history.rejected') : t('approvals.history.approved'),
      at: cr.reviewedAt,
      by: cr.reviewedBy,
      note: cr.reviewNotes,
      tone: cr.status === 'Rejected' ? 'neutral' : 'success',
    });
  if (cr.status === 'Applied') timeline.push({ key: 'applied', label: t('approvals.history.applied'), at: cr.reviewedAt, by: null, tone: 'success' });
  if (cr.status === 'ApplyFailed')
    timeline.push({ key: 'failed', label: t('approvals.history.applyFailed'), at: cr.reviewedAt, by: null, note: cr.applyError ? codeText(cr.applyError) : null, tone: 'danger' });
  if (cr.status === 'Cancelled') timeline.push({ key: 'cancelled', label: t('approvals.history.cancelled'), at: null, by: null, tone: 'neutral' });

  return (
    <>
      <Modal
        open={!cancelling}
        size="lg"
        title={`${t(`approvals.types.${cr.requestType}`)} · ${t(`approvals.statuses.${cr.status}`)}`}
        onClose={onClose}
        busy={busy}
        footer={
          decision ? (
            <>
              <Button onClick={() => setDecision(null)} disabled={busy}>
                {t('common.back')}
              </Button>
              <Button variant={decision === 'approve' ? 'primary' : 'danger'} loading={busy} onClick={() => void decide()}>
                {decision === 'approve' ? t('approvals.review.approveAndApply') : t('approvals.review.reject')}
              </Button>
            </>
          ) : (
            <>
              {canCancel && (
                <Button variant="danger-ghost" onClick={() => setCancelling(true)}>
                  {t('approvals.review.cancel')}
                </Button>
              )}
              {pending && canReview && (
                <>
                  <Button variant="danger-ghost" icon="x" onClick={() => setDecision('reject')}>
                    {t('approvals.review.reject')}
                  </Button>
                  <Button variant="primary" icon="check" onClick={() => setDecision('approve')}>
                    {t('approvals.review.approve')}
                  </Button>
                </>
              )}
              <Button onClick={onClose}>{t('common.close')}</Button>
            </>
          )
        }
      >
        <div className="stack">
          {cr.status === 'ApplyFailed' && cr.applyError && (
            <Alert tone="danger" detail={t('approvals.review.applyFailedHint')}>
              {t('approvals.review.applyFailed', { error: codeText(cr.applyError) })}
            </Alert>
          )}
          <dl className="kv">
            <dt>{t('approvals.fields.type')}</dt>
            <dd>
              {t(`approvals.types.${cr.requestType}`)}
              {cr.isDirectEdit && (
                <>
                  {' '}
                  <Badge tone="primary">{t('approvals.directEditBadge')}</Badge>
                </>
              )}
            </dd>
            <dt>{t('common.status')}</dt>
            <dd>
              <Badge tone={STATUS_TONE[cr.status] ?? 'neutral'}>{t(`approvals.statuses.${cr.status}`)}</Badge>
            </dd>
            <dt>{t('approvals.fields.match')}</dt>
            <dd>
              {match.data ? (
                <>
                  <span className="mono">{match.data.code}</span> · {match.data.teamAName} – {match.data.teamBName}
                </>
              ) : (
                '—'
              )}
              {game && ` · ${t('discipline.scope.gameLabel', { number: game.gameNumber })}`}
            </dd>
            <dt>{t('approvals.fields.entity')}</dt>
            <dd>
              {t(`approvals.entities.${cr.relatedEntityType}`, { defaultValue: cr.relatedEntityType })} <span className="mono subtle">{cr.relatedEntityId.slice(0, 8)}</span>
            </dd>
            <dt>{t('approvals.fields.requestedBy')}</dt>
            <dd>
              {names.user(cr.requestedBy)} · {date(cr.requestedAt)}
            </dd>
            <dt>{t('fields.reason')}</dt>
            <dd className="approvals-pre">{cr.reason}</dd>
            <dt>{t('approvals.fields.evidence')}</dt>
            <dd>
              <EvidenceList paths={cr.evidencePath ? [cr.evidencePath] : []} />
            </dd>
            {cr.reviewedBy && !cr.isDirectEdit && (
              <>
                <dt>{t('approvals.fields.reviewedBy')}</dt>
                <dd>
                  {names.user(cr.reviewedBy)} · {date(cr.reviewedAt)}
                </dd>
                <dt>{t('approvals.fields.reviewNotes')}</dt>
                <dd className="approvals-pre">{cr.reviewNotes || '—'}</dd>
              </>
            )}
          </dl>

          {impact && (
            <div className="stack-sm">
              <strong>{t('approvals.impact.title')}</strong>
              <div className="row">
                <Badge tone={impact.affectsScore ? 'warning' : 'neutral'}>{impact.affectsScore ? t('approvals.impact.affectsScore') : t('approvals.impact.noScore')}</Badge>
                {impact.affectsStandings && <Badge tone="danger">{t('approvals.impact.affectsStandings')}</Badge>}
                {impact.affectsBracket && <Badge tone="danger">{t('approvals.impact.affectsBracket')}</Badge>}
                <Badge>{t('approvals.impact.matchStatus', { status: t(`discipline.matchStatuses.${impact.matchStatus}`, { defaultValue: impact.matchStatus }) })}</Badge>
              </div>
              {impact.warning && <Alert tone="warning">{t(`approvals.impact.warnings.${impact.warning.replace(/\./g, '_')}`, { defaultValue: t('approvals.impact.completedMatch') })}</Alert>}
              {(impact.affectsStandings || impact.affectsBracket) && <Alert tone="info">{t('approvals.impact.noAutoRewrite')}</Alert>}
            </div>
          )}

          <div className="stack-sm">
            <strong>{t('approvals.diff.title')}</strong>
            {live.isLoading && cr.matchId ? (
              <LoadingState />
            ) : rows.length === 0 ? (
              <span className="subtle">{t('approvals.diff.empty')}</span>
            ) : (
              <div className="table-wrap approvals-diff">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">{t('approvals.diff.field')}</th>
                      <th scope="col">{t('approvals.diff.before')}</th>
                      <th scope="col">{t('approvals.diff.after')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.key} className={r.changed ? 'approvals-diff__changed' : undefined}>
                        <td>{r.label}</td>
                        <td className="approvals-diff__before">{r.before}</td>
                        <td className="approvals-diff__after">{r.after}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {pending && <span className="field__hint">{t('approvals.diff.versionHint')}</span>}
          </div>

          <div className="stack-sm">
            <strong>{t('approvals.history.title')}</strong>
            <ol className="approvals-timeline">
              {timeline.map((e) => (
                <li key={e.key}>
                  <Badge tone={e.tone} dot>
                    {e.label}
                  </Badge>
                  <span className="subtle">
                    {[e.at ? date(e.at) : null, e.by ? names.user(e.by) : null].filter(Boolean).join(' · ')}
                  </span>
                  {e.note && <div className="approvals-pre approvals-timeline__note">{e.note}</div>}
                </li>
              ))}
            </ol>
          </div>

          {decision && (
            <div className="stack-sm approvals-decision">
              {decision === 'approve' && <Alert tone={impact?.affectsScore ? 'warning' : 'info'}>{t('approvals.review.approveInfo')}</Alert>}
              <TextArea
                label={t('approvals.fields.reviewNotes')}
                optional={decision === 'approve'}
                hint={decision === 'reject' ? t('approvals.review.rejectHint') : undefined}
                value={notes}
                maxLength={2000}
                rows={3}
                onChange={(e) => setNotes(e.target.value)}
                onBlur={() => setNotesTouched(true)}
                error={notesTouched && notesMissing ? t('validation.required') : undefined}
              />
              {error ? <Alert tone="danger">{errorText(error)}</Alert> : null}
            </div>
          )}
        </div>
      </Modal>
      <ConfirmDialog
        open={cancelling}
        title={t('approvals.review.cancelTitle')}
        message={t('approvals.review.cancelMessage')}
        requireReason={false}
        tone="danger"
        confirmLabel={t('approvals.review.cancel')}
        onConfirm={async () => {
          await cancel.mutateAsync(cr.id);
          toast.success(t('approvals.review.cancelled'));
          onClose();
        }}
        onClose={() => setCancelling(false)}
      />
    </>
  );
}

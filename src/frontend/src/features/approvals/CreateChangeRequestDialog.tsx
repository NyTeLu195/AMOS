import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, ErrorAlert, LoadingState, Modal, Select, TextArea, useToast } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useMatchList, useMatchLive } from '@/features/discipline/api';
import { EvidenceField } from '@/features/discipline/components/EvidenceField';
import { EMPTY_SCOPE, ScopeFields, useCompleteScope, type ScopeValue } from '@/features/discipline/components/ScopeFields';
import { Permissions } from '@/lib/auth/permissions';
import { approvalsApi, useChangeRequestMutation } from './api';
import {
  DraftEditForm,
  GameResultEditForm,
  LineupEditForm,
  MatchResultEditForm,
  PenaltyEditForm,
  RemakeCompletedForm,
  ResultCancellationForm,
  SideEditForm,
  type PayloadResult,
} from './forms/PayloadForms';
import './approvals.css';
import { CHANGE_REQUEST_TYPES, type ChangeRequestDto, type ChangeRequestType, type PenaltyEditPayload } from './types';

export interface CreateChangeRequestDialogProps {
  open: boolean;
  onClose: () => void;
  /** Target match (prefilled, e.g. the Referee workspace's current match). Season / tournament are resolved from it. */
  matchId?: string;
  /** Target game of the match (prefilled). */
  gameId?: string;
  /** Target game attempt (Draft / Side / Lineup edits). Default: the game's official (or latest) attempt. */
  attemptId?: string;
  /** Penalty to edit (PenaltyEdit). */
  penaltyId?: string;
  initialType?: ChangeRequestType;
  /**
   * 'request' (default): Pending request for a Referee Lead / Admin (ChangeRequests.Create).
   * 'direct': applied immediately with a mandatory reason (Matches.DirectEdit).
   */
  mode?: 'request' | 'direct';
  /** Called with the created request (status Pending, or Applied for a direct edit). */
  onCreated?: (request: ChangeRequestDto) => void;
}

const ATTEMPT_TYPES: ChangeRequestType[] = ['DraftEdit', 'SideEdit', 'LineupEdit'];
const GAME_TYPES: ChangeRequestType[] = ['GameResultEdit', 'RemakeCompletedGame'];

/** Builds a typed Change Request (§28): target selection, one payload sub-form per type, reason and evidence. */
export function CreateChangeRequestDialog({
  open,
  onClose,
  matchId,
  gameId,
  attemptId,
  penaltyId,
  initialType,
  mode = 'request',
  onCreated,
}: CreateChangeRequestDialogProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const direct = mode === 'direct';
  const allowed = direct ? hasPermission(Permissions.MatchesDirectEdit) : hasPermission(Permissions.ChangeRequestsCreate);
  const defaultType: ChangeRequestType = initialType ?? (penaltyId ? 'PenaltyEdit' : 'DraftEdit');

  const [scope, setScope] = useState<ScopeValue>({ ...EMPTY_SCOPE, matchId: matchId ?? '', gameId: gameId ?? '', attemptId: attemptId ?? '' });
  const [type, setType] = useState<ChangeRequestType>(defaultType);
  const [result, setResult] = useState<PayloadResult>({ error: '' });
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const completion = useCompleteScope(scope, setScope, open);
  const matches = useMatchList({ seasonId: scope.seasonId || undefined }, open);
  const live = useMatchLive(open && scope.matchId ? scope.matchId : undefined);
  const create = useChangeRequestMutation(direct ? approvalsApi.direct : approvalsApi.create);

  useEffect(() => {
    if (!open) return;
    setScope({ ...EMPTY_SCOPE, matchId: matchId ?? '', gameId: gameId ?? '', attemptId: attemptId ?? '' });
    setType(defaultType);
    setResult({ error: '' });
    setReason('');
    setEvidence([]);
    setSubmitted(false);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const match = live.data?.match ?? matches.data?.find((m) => m.id === scope.matchId);
  const game = live.data?.games.find((g) => g.id === scope.gameId);
  const attempt =
    game?.attempts.find((a) => a.id === scope.attemptId) ??
    game?.attempts.find((a) => a.id === game.officialAttemptId) ??
    game?.attempts[game.attempts.length - 1];

  const needsAttempt = ATTEMPT_TYPES.includes(type);
  const needsGame = needsAttempt || GAME_TYPES.includes(type);
  const isPenalty = type === 'PenaltyEdit';
  const targetError = !scope.seasonId
    ? t('approvals.create.selectSeason')
    : !isPenalty && !scope.matchId
      ? t('approvals.create.selectMatch')
      : needsGame && !scope.gameId
        ? t('approvals.payload.selectGame')
        : needsAttempt && !attempt
          ? t('approvals.payload.noAttempt')
          : null;
  const reasonMissing = !reason.trim();

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setSubmitted(true);
    if (targetError || 'error' in result || reasonMissing || create.isPending) return;
    setError(null);
    try {
      const payload = isPenalty ? { ...(result.payload as PenaltyEditPayload), reason: reason.trim() } : result.payload;
      const created = await create.mutateAsync({
        requestType: type,
        relatedEntityId: result.entityId,
        proposedData: payload,
        reason: reason.trim(),
        evidencePath: evidence[0] ?? null,
      });
      if (created.status === 'Applied') toast.success(t('approvals.create.applied'));
      else toast.success(t('approvals.create.created'));
      onCreated?.(created);
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  const payloadForm = () => {
    if (targetError && !(isPenalty && scope.seasonId)) return <Alert tone="info">{targetError}</Alert>;
    if (live.isLoading && !isPenalty) return <LoadingState />;
    const common = { onResult: setResult, submitted };
    switch (type) {
      case 'DraftEdit':
        return match && attempt && <DraftEditForm match={match} attempt={attempt} {...common} />;
      case 'SideEdit':
        return match && attempt && <SideEditForm match={match} attempt={attempt} {...common} />;
      case 'LineupEdit':
        return match && attempt && <LineupEditForm match={match} attempt={attempt} {...common} />;
      case 'GameResultEdit':
        return match && game && <GameResultEditForm match={match} game={game} {...common} />;
      case 'RemakeCompletedGame':
        return match && game && <RemakeCompletedForm match={match} game={game} {...common} />;
      case 'MatchResultEdit':
        return match && <MatchResultEditForm match={match} {...common} />;
      case 'ResultCancellation':
        return match && <ResultCancellationForm match={match} game={game} {...common} />;
      case 'PenaltyEdit':
        return <PenaltyEditForm seasonId={scope.seasonId} matchId={scope.matchId || undefined} initialPenaltyId={penaltyId} {...common} />;
    }
  };

  return (
    <Modal
      open={open}
      size="lg"
      title={direct ? t('approvals.create.directTitle') : t('approvals.create.title')}
      onClose={onClose}
      busy={create.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={create.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant={direct ? 'danger' : 'primary'} type="submit" form="change-request-form" loading={create.isPending} disabled={!allowed}>
            {direct ? t('approvals.create.applyDirect') : t('approvals.create.submit')}
          </Button>
        </>
      }
    >
      {completion.resolving ? (
        <LoadingState />
      ) : (
        <form id="change-request-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
          {!allowed && <Alert tone="danger">{t('errors.AUTH_FORBIDDEN')}</Alert>}
          {direct ? <Alert tone="warning">{t('approvals.create.directWarning')}</Alert> : <Alert tone="info">{t('approvals.create.requestInfo')}</Alert>}
          <Select
            label={t('approvals.fields.type')}
            value={type}
            hint={t(`approvals.typeHints.${type}`)}
            onChange={(e) => {
              setType(e.target.value as ChangeRequestType);
              setResult({ error: '' });
            }}
            options={CHANGE_REQUEST_TYPES.map((x) => ({ value: x, label: t(`approvals.types.${x}`) }))}
          />
          <ScopeFields
            value={scope}
            onChange={setScope}
            lockScope={!!matchId}
            show={{ match: true, game: needsGame || type === 'ResultCancellation', attempt: needsAttempt }}
            required={{ match: !isPenalty, game: needsGame }}
          />
          {needsAttempt && attempt && !scope.attemptId && (
            <span className="field__hint">{t('approvals.create.attemptDefault', { number: attempt.attemptNumber })}</span>
          )}
          <div className="approvals-payload">{payloadForm()}</div>
          {submitted && 'error' in result && result.error && !targetError && <Alert tone="danger">{result.error}</Alert>}
          {submitted && targetError && <Alert tone="danger">{targetError}</Alert>}
          <TextArea
            label={t('fields.reason')}
            placeholder={t('ui.confirmDialog.reasonPlaceholder')}
            value={reason}
            maxLength={1000}
            rows={3}
            onChange={(e) => setReason(e.target.value)}
            error={submitted && reasonMissing ? t('ui.confirmDialog.reasonRequired') : undefined}
          />
          <EvidenceField label={t('approvals.fields.evidence')} value={evidence} onChange={setEvidence} max={1} disabled={create.isPending} />
          <ErrorAlert error={error ?? completion.error} />
        </form>
      )}
    </Modal>
  );
}

import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, ErrorAlert, Input, LoadingState, Modal, TextArea, useToast } from '@/components/ui';
import { isApiError } from '@/lib/api/errors';
import { useMatchResetPreview, useResetMatch } from '../hooks';
import { MatchResetIssueCodes, type Guid, type MatchResetCounts, type MatchResetIssue } from '../types';
import { MatchStatusBadge } from './Badges';

export interface ResetMatchDialogProps {
  open: boolean;
  /** The match to reset (code is what the user must type). */
  match: { id: Guid; code: string } | null;
  onClose: () => void;
  /** Called after a successful reset (queries are already invalidated). */
  onDone?: () => void;
}

const COUNT_KEYS: (keyof MatchResetCounts)[] = [
  'games',
  'attempts',
  'draftSlots',
  'confirmations',
  'overrides',
  'substitutions',
  'changeRequests',
  'statistics',
];

/**
 * "Reset match (test)" (Matches.Reset, ADR-040): returns a match to Scheduled by deleting its operational data. Shows
 * what will be deleted (preview counts), blocking issues (confirm disabled) and warnings, and requires a reason and the
 * typed match code. The preview is refetched every time the dialog opens.
 */
export function ResetMatchDialog({ open, match, onClose, onDone }: ResetMatchDialogProps) {
  if (!open || !match) return null;
  return <ResetMatchDialogBody match={match} onClose={onClose} onDone={onDone} />;
}

function ResetMatchDialogBody({ match, onClose, onDone }: { match: { id: Guid; code: string }; onClose: () => void; onDone?: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const preview = useMatchResetPreview(match.id, { refetchOnMount: 'always' });
  const reset = useResetMatch(match.id);
  const [reason, setReason] = useState('');
  const [typedCode, setTypedCode] = useState('');
  const [touched, setTouched] = useState(false);

  const p = preview.data;
  const code = p?.code ?? match.code;
  const blocking = p?.issues.filter((i) => i.blocking) ?? [];
  const warnings = p?.issues.filter((i) => !i.blocking) ?? [];
  const reasonMissing = reason.trim().length === 0;
  const codeMatches = typedCode.trim().toLowerCase() === code.toLowerCase();
  const pending = reset.isPending;
  const canSubmit = !!p && p.enabled && p.canReset && !reasonMissing && codeMatches && !pending && !preview.isFetching;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (!canSubmit) return;
    try {
      await reset.mutateAsync({ reason: reason.trim(), confirmationCode: typedCode.trim() });
      toast.success(t('matches.reset.done', { code }));
      onDone?.();
      onClose();
    } catch {
      // Shown by <ErrorAlert error={reset.error} />.
    }
  };

  const totalRows = p ? COUNT_KEYS.reduce((sum, k) => sum + p.counts[k], 0) : 0;
  const blockedError = isApiError(reset.error) && reset.error.code === 'MATCH_RESET_BLOCKED';

  return (
    <Modal
      open
      size="lg"
      title={t('matches.reset.title', { code })}
      onClose={onClose}
      busy={pending}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" icon="refresh" loading={pending} disabled={!canSubmit} onClick={() => void submit()}>
            {t('matches.reset.confirm')}
          </Button>
        </>
      }
    >
      {preview.isLoading ? (
        <LoadingState />
      ) : !p ? (
        <ErrorAlert error={preview.error} />
      ) : (
        <form className="form" onSubmit={(e) => void submit(e)}>
          {!p.enabled && <Alert tone="danger">{t('errors.MATCH_RESET_DISABLED')}</Alert>}
          <Alert tone="danger" detail={t('matches.reset.keeps')}>
            <strong>{t('matches.reset.testOnly')}</strong> {t('matches.reset.explanation')}
          </Alert>

          <div className="match-reset__status">
            <span className="subtle">{t('matches.reset.currentStatus')}</span>
            <MatchStatusBadge status={p.status} />
            <span className="subtle">→</span>
            <MatchStatusBadge status="Scheduled" />
          </div>

          <div>
            <div className="match-reset__heading">{t('matches.reset.deletedTitle')}</div>
            <dl className="match-reset__counts">
              {COUNT_KEYS.map((k) => (
                <div key={k} className={p.counts[k] > 0 ? 'match-reset__count match-reset__count--some' : 'match-reset__count'}>
                  <dt>{t(`matches.reset.counts.${k}`)}</dt>
                  <dd className="mono">{p.counts[k]}</dd>
                </div>
              ))}
            </dl>
            <div className="field__hint">{totalRows === 0 ? t('matches.reset.nothingRecorded') : t('matches.reset.alsoDeleted')}</div>
          </div>

          {blocking.length > 0 && (
            <Alert tone="danger" detail={<IssueList issues={blocking} />}>
              {t('matches.reset.blockedTitle')}
            </Alert>
          )}
          {warnings.length > 0 && (
            <Alert tone="warning" detail={<IssueList issues={warnings} />}>
              {t('matches.reset.warningsTitle')}
            </Alert>
          )}

          <TextArea
            label={t('matches.reset.reasonLabel')}
            placeholder={t('matches.reset.reasonPlaceholder')}
            value={reason}
            maxLength={1000}
            disabled={!p.canReset || pending}
            onChange={(e) => setReason(e.target.value)}
            onBlur={() => setTouched(true)}
            error={touched && reasonMissing && p.canReset ? t('ui.confirmDialog.reasonRequired') : undefined}
            required
          />
          <Input
            label={t('matches.reset.typeCodeLabel', { code })}
            hint={t('matches.reset.typeCodeHint')}
            value={typedCode}
            autoComplete="off"
            spellCheck={false}
            className="mono"
            disabled={!p.canReset || pending}
            onChange={(e) => setTypedCode(e.target.value)}
            error={touched && typedCode.trim() !== '' && !codeMatches ? t('matches.reset.codeMismatch', { code }) : undefined}
          />
          <ErrorAlert error={blockedError ? null : reset.error} />
          {blockedError && <Alert tone="danger">{t('errors.MATCH_RESET_BLOCKED')}</Alert>}
        </form>
      )}
    </Modal>
  );
}

function IssueList({ issues }: { issues: MatchResetIssue[] }) {
  const text = useIssueText();
  return (
    <ul className="match-reset__issues">
      {issues.map((i, n) => (
        <li key={`${i.code}-${n}`}>{text(i)}</li>
      ))}
    </ul>
  );
}

/** Translates a preview issue (`matches.reset.issues.<CODE>`) with its parameters. */
function useIssueText() {
  const { t } = useTranslation();
  return (issue: MatchResetIssue): string => {
    const params = issue.parameters ?? {};
    const num = (k: string) => (typeof params[k] === 'number' ? (params[k] as number) : Number(params[k] ?? 0) || 0);
    switch (issue.code) {
      case MatchResetIssueCodes.HasDiscipline:
        return t('matches.reset.issues.MATCH_RESET_HAS_DISCIPLINE', {
          incidents: num('incidents'),
          violations: num('violations'),
          penalties: num('penalties'),
        });
      case MatchResetIssueCodes.BracketProgressed: {
        const nodes = Array.isArray(params.nodes) ? (params.nodes as unknown[]).map(String).join(', ') : String(params.nodes ?? '');
        return t('matches.reset.issues.MATCH_RESET_BRACKET_PROGRESSED', { nodes: nodes || '—' });
      }
      case MatchResetIssueCodes.LaterSwissRound:
        return t('matches.reset.issues.MATCH_RESET_LATER_SWISS_ROUND', { round: params.round ?? '?' });
      default:
        return t('matches.reset.issues.unknown', { code: issue.code });
    }
  };
}

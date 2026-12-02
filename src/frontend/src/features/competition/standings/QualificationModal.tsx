import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, ErrorAlert, Modal, Select, TextArea } from '@/components/ui';
import { isApiError } from '@/lib/api/errors';
import { competitionApi } from '../api';
import { TeamCell } from '../components/TeamCell';
import { QUALIFICATION_TONE, useCompetitionLabels } from '../labels';
import { QUALIFICATION_STATUSES, type QualificationStatus, type StandingsTableDto } from '../types';

/**
 * Qualification management (§34): manual status per team (source becomes Manual, never overwritten by the
 * automatic calculation) or restore the automatic decision for the selected / all teams.
 */
export function QualificationModal({
  open,
  table,
  qualifiedCount,
  onClose,
  onDone,
  onConflict,
}: {
  open: boolean;
  table: StandingsTableDto;
  qualifiedCount: number | null | undefined;
  onClose: () => void;
  onDone: () => void;
  onConflict: () => Promise<unknown> | void;
}) {
  const { t } = useTranslation();
  const labels = useCompetitionLabels();
  const rows = useMemo(() => [...table.rows].sort((a, b) => a.effectiveRank - b.effectiveRank), [table.rows]);
  const [values, setValues] = useState<Record<string, QualificationStatus>>({});
  const [restore, setRestore] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState<'save' | 'restore' | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!open) return;
    setValues(Object.fromEntries(table.rows.map((r) => [r.teamId, r.qualificationStatus])));
    setRestore(new Set());
    setReason('');
    setTouched(false);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const changes = rows.filter((r) => values[r.teamId] && values[r.teamId] !== r.qualificationStatus);
  const reasonMissing = reason.trim().length === 0;

  const handle = async (mode: 'save' | 'restore') => {
    setTouched(true);
    if (reasonMissing) return;
    if (mode === 'save' && changes.length === 0) return;
    setBusy(mode);
    setError(null);
    try {
      if (mode === 'save') {
        await competitionApi.setQualification(table.id!, {
          items: changes.map((r) => ({ teamId: r.teamId, status: values[r.teamId] })),
          reason: reason.trim(),
          expectedVersion: table.version,
        });
      } else {
        await competitionApi.restoreQualification(table.id!, { teamIds: restore.size ? [...restore] : null, reason: reason.trim() });
      }
      onDone();
      onClose();
    } catch (e) {
      setError(e);
      if (isApiError(e) && e.isConflict) await onConflict();
    } finally {
      setBusy(null);
    }
  };

  const toggleRestore = (id: string) =>
    setRestore((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <Modal
      open={open}
      size="lg"
      title={t('competition.qualification.title')}
      onClose={onClose}
      busy={busy !== null}
      footer={
        <>
          <Button onClick={onClose} disabled={busy !== null}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger-ghost" icon="refresh" loading={busy === 'restore'} disabled={busy !== null} onClick={() => void handle('restore')}>
            {restore.size ? t('competition.qualification.restoreSelected', { count: restore.size }) : t('competition.qualification.restoreAll')}
          </Button>
          <Button variant="primary" loading={busy === 'save'} disabled={busy !== null || changes.length === 0} onClick={() => void handle('save')}>
            {t('competition.qualification.save', { count: changes.length })}
          </Button>
        </>
      }
    >
      <div className="stack">
        <p className="muted">
          {qualifiedCount
            ? t('competition.qualification.autoRule', { count: qualifiedCount })
            : t('competition.qualification.noAutoRule')}
        </p>
        {!table.scopeCompleted && <Alert tone="info">{t('competition.qualification.scopeIncomplete')}</Alert>}
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th className="num">{t('competition.standings.columns.rank')}</th>
                <th>{t('competition.standings.columns.team')}</th>
                <th>{t('competition.qualification.current')}</th>
                <th>{t('competition.qualification.newStatus')}</th>
                <th>{t('competition.qualification.restoreColumn')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.teamId} className={values[r.teamId] !== r.qualificationStatus ? 'table__row--highlight' : undefined}>
                  <td className="num">{r.effectiveRank}</td>
                  <td>
                    <TeamCell team={r.team} />
                  </td>
                  <td>
                    <Badge tone={QUALIFICATION_TONE[r.qualificationStatus]}>{labels.qualification(r.qualificationStatus)}</Badge>
                    <span className="table__cell-sub" title={r.qualificationReason ?? undefined}>
                      {labels.source(r.qualificationSource)}
                    </span>
                  </td>
                  <td>
                    <Select
                      aria-label={t('competition.qualification.newStatus')}
                      value={values[r.teamId] ?? r.qualificationStatus}
                      onChange={(e) => setValues((v) => ({ ...v, [r.teamId]: e.target.value as QualificationStatus }))}
                      options={QUALIFICATION_STATUSES.map((s) => ({ value: s, label: labels.qualification(s) }))}
                    />
                  </td>
                  <td>
                    {r.qualificationSource === 'Manual' && (
                      <input
                        type="checkbox"
                        aria-label={t('competition.qualification.restoreColumn')}
                        checked={restore.has(r.teamId)}
                        onChange={() => toggleRestore(r.teamId)}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <TextArea
          label={t('ui.confirmDialog.reasonLabel')}
          placeholder={t('ui.confirmDialog.reasonPlaceholder')}
          value={reason}
          maxLength={1000}
          required
          onChange={(e) => setReason(e.target.value)}
          onBlur={() => setTouched(true)}
          error={touched && reasonMissing ? t('ui.confirmDialog.reasonRequired') : undefined}
        />
        {isApiError(error) && error.isConflict && <Alert tone="warning">{t('ui.states.conflict')}</Alert>}
        <ErrorAlert error={error} />
      </div>
    </Modal>
  );
}

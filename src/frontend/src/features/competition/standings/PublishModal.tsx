import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Checkbox, ErrorAlert, Modal, TextArea } from '@/components/ui';
import { isApiError } from '@/lib/api/errors';
import { competitionApi } from '../api';
import type { StandingsTableDto } from '../types';

/** Publish the current ranking as the new Official Rank (§34). Reason optional; pending ties need explicit consent. */
export function PublishModal({
  open,
  table,
  onClose,
  onDone,
  onConflict,
}: {
  open: boolean;
  table: StandingsTableDto;
  onClose: () => void;
  onDone: (published: StandingsTableDto) => void;
  onConflict: () => Promise<unknown> | void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const [allowPending, setAllowPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setAllowPending(false);
      setError(null);
    }
  }, [open]);

  const pendingUnresolved = table.rows.some((r) => r.isPendingTieBreak && r.manualRank === null);
  const manualCount = table.rows.filter((r) => r.manualRank !== null).length;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await competitionApi.publish(table.id!, {
        reason: reason.trim() || null,
        allowPendingTieBreak: allowPending,
        expectedVersion: table.version,
      });
      onDone(result);
      onClose();
    } catch (e) {
      setError(e);
      if (isApiError(e) && e.isConflict) await onConflict();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t('competition.publish.title')}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" icon="broadcast" loading={busy} disabled={pendingUnresolved && !allowPending} onClick={() => void submit()}>
            {t('competition.publish.confirm')}
          </Button>
        </>
      }
    >
      <div className="form">
        <p>{t('competition.publish.message', { version: table.publishedVersion + 1 })}</p>
        {manualCount > 0 && <Alert tone="info">{t('competition.publish.manualCount', { count: manualCount })}</Alert>}
        {table.hasRankWarning && <Alert tone="warning">{t('competition.standings.rankWarningHint')}</Alert>}
        {pendingUnresolved && (
          <>
            <Alert tone="warning">{t('competition.publish.pendingWarning')}</Alert>
            <Checkbox label={t('competition.publish.allowPending')} checked={allowPending} onChange={(e) => setAllowPending(e.target.checked)} />
          </>
        )}
        <TextArea
          label={t('ui.confirmDialog.reasonLabel')}
          optional
          placeholder={t('ui.confirmDialog.reasonPlaceholder')}
          value={reason}
          maxLength={1000}
          onChange={(e) => setReason(e.target.value)}
        />
        {isApiError(error) && error.isConflict && <Alert tone="warning">{t('ui.states.conflict')}</Alert>}
        <ErrorAlert error={error} />
      </div>
    </Modal>
  );
}

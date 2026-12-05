import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ErrorAlert, LoadingState, Modal, TextArea, useToast } from '@/components/ui';
import { competitionApi, useCompetitionMutation } from '../api';
import { SwissPairsEditor, withSwissTeamNames, type SwissPairsDraft } from '../engine/SwissPairsEditor';
import type { SwissApplyRequest, SwissPreviewDto, SwissPreviewRequest } from '../types';

export interface SwissPoolTarget {
  round: number;
  /** Record of the pool ("1-0"). */
  record: string;
  teamIds: string[];
}

/**
 * Pairs one record pool of a Swiss round from the season overview: suggestion limited to the pool's teams,
 * editable like the Competition Engine, then the matches of these pairs are created (the rest of the round
 * can be paired later, pool by pool).
 */
export function SwissPoolPairingModal({ stageId, target, onClose }: { stageId: string; target: SwissPoolTarget | null; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [result, setResult] = useState<SwissPreviewDto | null>(null);
  const [draft, setDraft] = useState<SwissPairsDraft | null>(null);
  const [reason, setReason] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const preview = useCompetitionMutation((body: SwissPreviewRequest) => competitionApi.previewSwiss(stageId, body));
  const apply = useCompetitionMutation((body: SwissApplyRequest) => competitionApi.applySwiss(stageId, body), [['matches']]);

  const targetKey = target ? `${target.round}:${target.record}:${target.teamIds.join(',')}` : '';
  useEffect(() => {
    setResult(null);
    setDraft(null);
    setReason('');
    setSubmitted(false);
    setError(null);
    if (!target) return;
    preview
      .mutateAsync({ groupId: null, round: target.round, teamIds: target.teamIds })
      .then(setResult)
      .catch(setError);
  }, [targetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const reasonMissing = reason.trim().length === 0;
  const submit = async () => {
    setSubmitted(true);
    if (!result || !draft?.valid || reasonMissing) return;
    setError(null);
    try {
      const r = await apply.mutateAsync({ groupId: null, round: result.round, ...draft.body, reason: reason.trim() });
      toast.success(t('competition.engine.matchesCreated', { count: r.matchIds.length }));
      onClose();
    } catch (e) {
      setError(withSwissTeamNames(e, result));
    }
  };

  return (
    <Modal
      open={!!target}
      size="lg"
      busy={apply.isPending}
      title={target ? t('competition.overview.pairPool.title', { round: target.round, record: target.record }) : ''}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={apply.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" icon="check" loading={apply.isPending} disabled={!draft?.valid} onClick={() => void submit()}>
            {t('competition.overview.pairPool.apply', { count: draft?.count ?? 0 })}
          </Button>
        </>
      }
    >
      <div className="stack">
        <p className="muted">{t('competition.overview.pairPool.intro')}</p>
        {preview.isPending && <LoadingState />}
        {result && <SwissPairsEditor key={targetKey} stageId={stageId} result={result} onChange={setDraft} showFinishedNote={false} />}
        {result && (
          <TextArea
            label={t('ui.confirmDialog.reasonLabel')}
            placeholder={t('ui.confirmDialog.reasonPlaceholder')}
            value={reason}
            maxLength={1000}
            rows={2}
            onChange={(e) => setReason(e.target.value)}
            error={submitted && reasonMissing ? t('ui.confirmDialog.reasonRequired') : undefined}
          />
        )}
        <ErrorAlert error={error} />
      </div>
    </Modal>
  );
}

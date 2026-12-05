import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, ConfirmDialog, ErrorAlert, Input, Select, useToast, type BadgeTone } from '@/components/ui';
import type { GroupDto } from '@/features/tournaments/types';
import { useFormat } from '@/i18n/helpers';
import { competitionApi, useCompetitionMutation, useStageCompetitionSettings } from '../api';
import { TeamCell } from '../components/TeamCell';
import { signed } from '../labels';
import type { SwissApplyRequest, SwissPreviewDto, SwissPreviewRequest, SwissTeamStatus } from '../types';
import { SwissPairsEditor, withSwissTeamNames, type SwissPairsDraft } from './SwissPairsEditor';

const STATUS_TONE: Record<SwissTeamStatus, BadgeTone> = {
  Active: 'info',
  Advanced: 'success',
  Eliminated: 'danger',
};

/**
 * Swiss pairing (§8): the preview suggests pairs by record (manual pairing preferred); every pair and the bye
 * stay editable before Apply. Rematches require explicit consent. A round can also be paired pool by pool
 * (record pools of the season overview): teams already paired in the round are left out.
 */
export function SwissPanel({ stageId, groups }: { stageId: string; groups: GroupDto[] }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const toast = useToast();
  const settings = useStageCompetitionSettings(stageId).data;
  const [groupId, setGroupId] = useState('');
  const [round, setRound] = useState('');
  const [result, setResult] = useState<SwissPreviewDto | null>(null);
  const [version, setVersion] = useState(0);
  const [draft, setDraft] = useState<SwissPairsDraft | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [confirming, setConfirming] = useState(false);
  const preview = useCompetitionMutation((body: SwissPreviewRequest) => competitionApi.previewSwiss(stageId, body));
  const apply = useCompetitionMutation((body: SwissApplyRequest) => competitionApi.applySwiss(stageId, body), [['matches']]);

  const suggest = async () => {
    setError(null);
    try {
      const r = await preview.mutateAsync({ groupId: groupId || null, round: round.trim() ? Number(round) : null });
      setResult(r);
      setDraft(null);
      setVersion((v) => v + 1);
    } catch (e) {
      setResult(null);
      setError(e);
    }
  };

  const formatParts = [
    settings?.swissWinsToAdvance != null && t('competition.engine.swiss.advanceAt', { count: settings.swissWinsToAdvance }),
    settings?.swissLossesToEliminate != null && t('competition.engine.swiss.eliminateAt', { count: settings.swissLossesToEliminate }),
    settings?.swissDecisiveBestOf != null && t('competition.engine.swiss.decisiveAt', { n: settings.swissDecisiveBestOf }),
  ].filter((x): x is string => !!x);

  return (
    <div className="stack">
      <p className="muted">{t('competition.engine.swiss.intro')}</p>
      <div className="toolbar">
        {groups.length > 0 && (
          <Select
            label={t('competition.scope.group')}
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
            options={[{ value: '', label: t('competition.engine.wholeStage') }, ...groups.map((g) => ({ value: g.id, label: g.name }))]}
          />
        )}
        <Input
          label={t('competition.engine.swiss.round')}
          optional
          type="number"
          min={1}
          value={round}
          hint={t('competition.engine.swiss.roundHint')}
          onChange={(e) => setRound(e.target.value)}
        />
        <div className="comp-toolbar-actions">
          <Button icon="sync" loading={preview.isPending} onClick={() => void suggest()}>
            {t('competition.engine.swiss.suggest')}
          </Button>
        </div>
      </div>
      {formatParts.length > 0 && (
        <div className="comp-swiss-format">
          {formatParts.map((x) => (
            <Badge key={x} tone="neutral">
              {x}
            </Badge>
          ))}
        </div>
      )}
      <ErrorAlert error={error} />

      {result && (
        <div className="grid-2 comp-draw">
          <div className="stack-sm">
            <h3 className="comp-subtitle">{t('competition.engine.swiss.records', { round: result.round })}</h3>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('competition.standings.columns.team')}</th>
                    <th className="num" title={t('competition.engine.swiss.recordLong')}>
                      {t('competition.engine.swiss.record')}
                    </th>
                    <th className="num">{t('competition.standings.columns.gd')}</th>
                    <th>{t('competition.engine.swiss.status')}</th>
                    <th className="num">{t('competition.engine.seed')}</th>
                    <th>{t('competition.engine.bye')}</th>
                  </tr>
                </thead>
                <tbody>
                  {result.standings.map((s) => (
                    <tr key={s.team.teamId}>
                      <td>
                        <TeamCell team={s.team} />
                      </td>
                      <td className="num">
                        {s.matchWins}–{s.matchLosses ?? 0}
                      </td>
                      <td className="num">{signed(s.gameDifference, fmt.number)}</td>
                      <td>
                        <Badge tone={STATUS_TONE[s.status ?? 'Active'] ?? 'neutral'}>
                          {t(`competition.engine.swiss.statuses.${s.status ?? 'Active'}`, { defaultValue: s.status })}
                        </Badge>
                      </td>
                      <td className="num">{s.seed ?? '—'}</td>
                      <td>{s.hadBye ? t('common.yes') : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="stack-sm">
            <h3 className="comp-subtitle">{t('competition.engine.swiss.pairs', { round: result.round })}</h3>
            <SwissPairsEditor key={version} stageId={stageId} result={result} onChange={setDraft} />
            <div className="row">
              <Button variant="primary" icon="check" disabled={!draft?.valid} onClick={() => setConfirming(true)}>
                {t('competition.engine.swiss.apply')}
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirming}
        tone="primary"
        title={t('competition.engine.swiss.applyTitle', { round: result?.round ?? '' })}
        message={t('competition.engine.swiss.applyMessage', { count: draft?.count ?? 0 })}
        onConfirm={async (reason) => {
          let r;
          try {
            r = await apply.mutateAsync({ groupId: groupId || null, round: result!.round, ...draft!.body, reason });
          } catch (e) {
            throw withSwissTeamNames(e, result);
          }
          setResult(null);
          setDraft(null);
          toast.success(t('competition.engine.matchesCreated', { count: r.matchIds.length }));
        }}
        onClose={() => setConfirming(false)}
      />
    </div>
  );
}

import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Modal } from '@/components/ui';
import { useFormat } from '@/i18n/helpers';
import { TeamCell } from '../components/TeamCell';
import { QUALIFICATION_TONE, useCompetitionLabels } from '../labels';
import type { StandingRowDto, StandingsTableDto } from '../types';

const OUTCOME_TONE: Record<string, 'success' | 'neutral' | 'warning' | 'danger' | 'info'> = {
  Separated: 'success',
  Equal: 'neutral',
  SkippedIncompleteData: 'warning',
  SkippedIncompleteHeadToHead: 'warning',
  NotAvailable: 'neutral',
  Unresolved: 'danger',
  Disqualified: 'danger',
};

/** Ranking Explanation of one team (§33.1): ranks, point breakdown and every evaluated tie-breaker. */
export function ExplanationModal({ row, table, onClose }: { row: StandingRowDto | null; table: StandingsTableDto | undefined; onClose: () => void }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const labels = useCompetitionLabels();
  const ex = row?.explanation;

  return (
    <Modal
      open={!!row}
      size="lg"
      dismissOnOverlay
      title={t('competition.explanation.title')}
      onClose={onClose}
      footer={<Button onClick={onClose}>{t('common.close')}</Button>}
    >
      {row && (
        <div className="stack">
          <div className="row-between">
            <TeamCell team={row.team} size={32} showCode />
            <Badge tone={QUALIFICATION_TONE[row.qualificationStatus]}>{labels.qualification(row.qualificationStatus)}</Badge>
          </div>

          <dl className="kv comp-kv">
            <dt>{t('competition.standings.columnsLong.calc')}</dt>
            <dd>{row.calculatedRank}</dd>
            <dt>{t('competition.standings.columnsLong.manual')}</dt>
            <dd>
              {row.manualRank ?? '—'}
              {row.manualRankReason && <span className="table__cell-sub">{t('competition.explanation.reason', { reason: row.manualRankReason })}</span>}
            </dd>
            <dt>{t('competition.explanation.effectiveRank')}</dt>
            <dd>{row.effectiveRank}</dd>
            <dt>{t('competition.standings.columnsLong.official')}</dt>
            <dd>
              {row.officialRank ?? '—'}
              {row.officialRankIsManual && <span className="table__cell-sub">{t('competition.standings.officialManual')}</span>}
            </dd>
            <dt>{t('competition.explanation.points')}</dt>
            <dd>
              {t('competition.explanation.pointsFormula', {
                base: fmt.number(row.basePoints),
                deductions: fmt.number(Math.abs(row.deductionPoints)),
                adjustments: fmt.number(row.adjustmentPoints),
                total: fmt.number(row.rankingPoints),
              })}
            </dd>
            <dt>{t('competition.standings.columnsLong.td')}</dt>
            <dd>
              {row.towerDataComplete
                ? t('competition.explanation.towers', {
                    destroyed: row.towersDestroyed ?? 0,
                    lost: row.towersLost ?? 0,
                    diff: row.towerDifference ?? 0,
                  })
                : t('competition.standings.towerIncomplete')}
            </dd>
            {row.qualificationReason && (
              <>
                <dt>{t('competition.explanation.qualificationReason')}</dt>
                <dd>{row.qualificationReason}</dd>
              </>
            )}
          </dl>

          {row.rankWarning && <Alert tone="warning">{t('competition.standings.rankWarningHint')}</Alert>}
          {row.isDisqualified && <Alert tone="danger">{t('competition.explanation.disqualified')}</Alert>}

          {ex ? (
            <>
              <p>
                {ex.pendingTieBreak
                  ? t('competition.explanation.pending')
                  : ex.decidedBy
                    ? t('competition.explanation.decidedBy', {
                        criterion: labels.criterion(ex.decidedBy) + (ex.decidedByDetail ? ` · ${labels.criterion(ex.decidedByDetail)}` : ''),
                      })
                    : t('competition.explanation.notTied')}
              </p>
              {ex.steps.length > 0 && (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>{t('competition.explanation.criterion')}</th>
                        <th>{t('competition.explanation.outcome')}</th>
                        <th className="num">{t('competition.explanation.teamsCompared')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ex.steps.map((s, i) => (
                        <tr key={i}>
                          <td>{i + 1}</td>
                          <td>
                            {labels.criterion(s.criterion)}
                            {s.detail && <span className="table__cell-sub">{labels.criterion(s.detail)}</span>}
                          </td>
                          <td>
                            <Badge tone={OUTCOME_TONE[s.outcome] ?? 'neutral'}>{labels.outcome(s.outcome)}</Badge>
                          </td>
                          <td className="num">{s.teamsCompared}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : (
            <p className="muted">{t('competition.explanation.none')}</p>
          )}

          {table?.ranking && (
            <p className="subtle">
              {t('competition.explanation.configured', {
                order: (table.ranking.tieBreakers.length ? table.ranking.tieBreakers : []).map(labels.criterion).join(' → ') || t('common.none'),
              })}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

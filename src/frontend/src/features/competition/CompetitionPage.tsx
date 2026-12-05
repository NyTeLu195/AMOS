import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Alert, Badge, Card, EmptyState, PageHeader, Tabs, type TabItem } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useTournamentLabels } from '@/features/tournaments/labels';
import { Permissions } from '@/lib/auth/permissions';
import { useCompetitionRealtime } from './api';
import { ScopeSelector, useScopeData, useScopeParams } from './components/ScopeSelector';
import { BracketPanel } from './engine/BracketPanel';
import { GroupDrawPanel } from './engine/GroupDrawPanel';
import { RoundRobinPanel } from './engine/RoundRobinPanel';
import { useSeasonTeamIndex } from './engine/shared';
import { SwissPanel } from './engine/SwissPanel';
import { TieBreakPanel } from './engine/TieBreakPanel';
import './competition.css';

type EngineTab = 'groupDraw' | 'roundRobin' | 'swiss' | 'bracket' | 'tieBreak';

const ELIMINATION = ['SingleElimination', 'DoubleElimination', 'Playoffs', 'UpperBracket', 'LowerBracket', 'GrandFinal'];

/** Suggested tool for a stage type (every tool stays available: automation is optional, §7.4). */
function defaultTab(stageType: string | undefined, hasGroups: boolean): EngineTab {
  if (!stageType) return 'groupDraw';
  if (stageType === 'Swiss') return 'swiss';
  if (ELIMINATION.includes(stageType)) return 'bracket';
  if (stageType === 'GroupStage') return hasGroups ? 'groupDraw' : 'roundRobin';
  return 'roundRobin';
}

/** Competition Engine (§8): group draw, Round Robin, Swiss pairing, brackets and tie-break matches. */
export default function CompetitionPage() {
  const { t } = useTranslation();
  const stageLabels = useTournamentLabels();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.CompetitionManage);
  const canTieBreak = hasPermission(Permissions.MatchesCreateTieBreak);
  useCompetitionRealtime({ notify: true });

  const scope = useScopeParams();
  const data = useScopeData(scope);
  const teams = useSeasonTeamIndex(scope.seasonId);
  const [params, setParams] = useSearchParams();

  const tabs: TabItem[] = [
    ...(canManage
      ? [
          { id: 'groupDraw', label: t('competition.engine.tabs.groupDraw') },
          { id: 'roundRobin', label: t('competition.engine.tabs.roundRobin') },
          { id: 'swiss', label: t('competition.engine.tabs.swiss') },
        ]
      : []),
    { id: 'bracket', label: t('competition.engine.tabs.bracket') },
    ...(canTieBreak ? [{ id: 'tieBreak', label: t('competition.engine.tabs.tieBreak') }] : []),
  ];
  const requested = params.get('tool') as EngineTab | null;
  const fallback = defaultTab(data.stage?.type, data.groups.length > 0);
  const tab: EngineTab =
    requested && tabs.some((x) => x.id === requested)
      ? requested
      : tabs.some((x) => x.id === fallback)
        ? fallback
        : ((tabs[0]?.id as EngineTab) ?? 'bracket');

  // Drop a tool selection that is not available to this user.
  useEffect(() => {
    if (requested && !tabs.some((x) => x.id === requested)) {
      setParams((p) => {
        const n = new URLSearchParams(p);
        n.delete('tool');
        return n;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requested, canManage, canTieBreak]);

  const setTab = (id: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.set('tool', id);
        return n;
      },
      { replace: true },
    );

  const stage = data.stage;
  return (
    <div className="page comp-page">
      <PageHeader title={t('nav.competition')} subtitle={t('modules.competition')} />
      <Card>
        <ScopeSelector scope={scope} />
      </Card>

      {!scope.seasonId || !scope.stageId || !stage ? (
        <EmptyState icon="trophy" title={t('competition.engine.emptyTitle')} description={t('competition.engine.emptyDescription')} />
      ) : (
        <Card
          title={stage.name}
          subtitle={
            <span className="row">
              <Badge tone="info">{stageLabels.stageType(stage.type)}</Badge>
              <span className="subtle">
                {t('competition.engine.stageSummary', { teams: teams.teams.length, groups: data.groups.length })}
              </span>
            </span>
          }
          flush
        >
          <Tabs items={tabs} value={tab} onChange={setTab} />
          <div className="comp-tab-body">
            {!canManage && tab !== 'tieBreak' && <Alert tone="info">{t('ui.states.readOnly')}</Alert>}
            {teams.error ? <Alert tone="danger">{t('ui.states.error')}</Alert> : null}
            {tab === 'groupDraw' && <GroupDrawPanel stageId={stage.id} groups={data.groups} teams={teams} />}
            {tab === 'roundRobin' && <RoundRobinPanel stage={stage} groups={data.groups} teams={teams} />}
            {tab === 'swiss' && <SwissPanel stageId={stage.id} groups={data.groups} />}
            {tab === 'bracket' && <BracketPanel stageId={stage.id} stageType={stage.type} teams={teams} stages={data.stages} />}
            {tab === 'tieBreak' && <TieBreakPanel seasonId={scope.seasonId} stageId={stage.id} groups={data.groups} />}
          </div>
        </Card>
      )}
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Button, ConfirmDialog, ErrorAlert, Input, Select, useToast } from '@/components/ui';
import type { GroupDto } from '@/features/tournaments/types';
import { competitionApi, useCompetitionMutation } from '../api';
import { TeamCell } from '../components/TeamCell';
import { useCompetitionLabels } from '../labels';
import { GROUP_DRAW_METHODS, type GroupDrawMethod } from '../types';
import type { SeasonTeamIndex } from './shared';

/**
 * Group draw (§8): Random / SeededSnake / SeededPots preview (reproducible with a random seed) or a manual
 * assignment; the assignment table stays editable before Apply (refused when a group already has matches).
 */
export function GroupDrawPanel({ stageId, groups, teams }: { stageId: string; groups: GroupDto[]; teams: SeasonTeamIndex }) {
  const { t } = useTranslation();
  const toast = useToast();
  const labels = useCompetitionLabels();
  const queryClient = useQueryClient();
  const [method, setMethod] = useState<GroupDrawMethod>('SeededSnake');
  const [seed, setSeed] = useState('');
  const [included, setIncluded] = useState<Set<string>>(new Set());
  const [assignment, setAssignment] = useState<Record<string, string>>({});
  const [drawnSeed, setDrawnSeed] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [confirming, setConfirming] = useState(false);
  const preview = useCompetitionMutation((body: { method: GroupDrawMethod; teamIds: string[] | null; randomSeed: number | null }) =>
    competitionApi.previewGroupDraw(stageId, body),
  );
  const apply = useCompetitionMutation(
    (body: { assignments: { groupId: string; teamIds: string[] }[]; reason: string }) => competitionApi.applyGroupDraw(stageId, body),
    [['tournaments']],
  );

  const currentKey = groups.map((g) => g.id + g.teamIds.join(',')).join('|');
  // Start from the current group memberships.
  useEffect(() => {
    const a: Record<string, string> = {};
    groups.forEach((g) => g.teamIds.forEach((id) => (a[id] = g.id)));
    setAssignment(a);
    setIncluded(new Set(teams.teams.map((x) => x.teamId)));
    setDrawnSeed(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentKey, teams.teams.length]);

  const allIncluded = teams.teams.length > 0 && teams.teams.every((x) => included.has(x.teamId));

  const runPreview = async () => {
    setError(null);
    try {
      const r = await preview.mutateAsync({
        method,
        teamIds: allIncluded ? null : [...included],
        randomSeed: seed.trim() ? Number(seed) : null,
      });
      const a: Record<string, string> = {};
      r.groups.forEach((g) => g.teams.forEach((x) => (a[x.teamId] = g.groupId)));
      setAssignment(a);
      setDrawnSeed(r.randomSeed);
    } catch (e) {
      setError(e);
    }
  };

  const grouped = useMemo(
    () =>
      groups.map((g) => ({
        group: g,
        teamIds: teams.teams.filter((x) => assignment[x.teamId] === g.id).map((x) => x.teamId),
      })),
    [groups, teams.teams, assignment],
  );
  const assignedCount = grouped.reduce((n, g) => n + g.teamIds.length, 0);

  if (groups.length === 0) return <Alert tone="warning">{t('errors.COMPETITION_GROUPS_REQUIRED')}</Alert>;

  return (
    <div className="stack">
      <p className="muted">{t('competition.engine.groupDraw.intro')}</p>
      <div className="toolbar">
        <Select
          label={t('competition.engine.groupDraw.method')}
          value={method}
          onChange={(e) => setMethod(e.target.value as GroupDrawMethod)}
          options={GROUP_DRAW_METHODS.map((m) => ({ value: m, label: labels.drawMethod(m) }))}
        />
        <Input
          label={t('competition.engine.groupDraw.randomSeed')}
          optional
          type="number"
          value={seed}
          onChange={(e) => setSeed(e.target.value)}
          hint={t('competition.engine.groupDraw.randomSeedHint')}
        />
        <div className="comp-toolbar-actions">
          <Button icon="sync" loading={preview.isPending} disabled={included.size === 0} onClick={() => void runPreview()}>
            {t('competition.engine.groupDraw.preview')}
          </Button>
        </div>
      </div>
      <p className="subtle">{t(`competition.engine.groupDraw.methodHint.${method}`)}</p>
      {drawnSeed !== null && <Alert tone="info">{t('competition.engine.groupDraw.drawn', { seed: drawnSeed })}</Alert>}
      <ErrorAlert error={error} />

      <div className="grid-2 comp-draw">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('competition.engine.include')}</th>
                <th className="num">{t('competition.engine.seed')}</th>
                <th>{t('competition.standings.columns.team')}</th>
                <th>{t('competition.scope.group')}</th>
              </tr>
            </thead>
            <tbody>
              {teams.teams.map((x) => (
                <tr key={x.teamId}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={t('competition.engine.include')}
                      checked={included.has(x.teamId)}
                      onChange={(e) =>
                        setIncluded((s) => {
                          const n = new Set(s);
                          if (e.target.checked) n.add(x.teamId);
                          else n.delete(x.teamId);
                          return n;
                        })
                      }
                    />
                  </td>
                  <td className="num">{x.seed ?? '—'}</td>
                  <td>
                    <TeamCell team={teams.ref(x.teamId)} />
                  </td>
                  <td>
                    <Select
                      aria-label={t('competition.scope.group')}
                      value={assignment[x.teamId] ?? ''}
                      onChange={(e) => setAssignment((a) => ({ ...a, [x.teamId]: e.target.value }))}
                      options={[{ value: '', label: t('competition.engine.groupDraw.unassigned') }, ...groups.map((g) => ({ value: g.id, label: g.name }))]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="stack-sm">
          {grouped.map(({ group, teamIds }) => (
            <div key={group.id} className="comp-group-box">
              <div className="row-between">
                <strong>{group.name}</strong>
                <span className="subtle">{t('competition.engine.teamCount', { count: teamIds.length })}</span>
              </div>
              {teamIds.length === 0 ? (
                <span className="subtle">{t('competition.engine.groupDraw.emptyGroup')}</span>
              ) : (
                <ol className="comp-list">
                  {teamIds.map((id) => (
                    <li key={id}>
                      <TeamCell team={teams.ref(id)} size={20} />
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="row">
        <Button variant="primary" icon="check" disabled={assignedCount === 0} onClick={() => setConfirming(true)}>
          {t('competition.engine.groupDraw.apply')}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        tone="primary"
        title={t('competition.engine.groupDraw.applyTitle')}
        message={t('competition.engine.groupDraw.applyMessage', { count: assignedCount, groups: groups.length })}
        warning={t('competition.engine.groupDraw.applyWarning')}
        onConfirm={async (reason) => {
          await apply.mutateAsync({ assignments: grouped.map((g) => ({ groupId: g.group.id, teamIds: g.teamIds })), reason });
          await queryClient.invalidateQueries({ queryKey: ['tournaments', 'groups', stageId] });
          toast.success(t('competition.engine.groupDraw.applied'));
        }}
        onClose={() => setConfirming(false)}
      />
    </div>
  );
}

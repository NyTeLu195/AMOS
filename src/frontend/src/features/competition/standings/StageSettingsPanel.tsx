import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Checkbox, ConfirmDialog, ErrorState, Input, LoadingState, Select, useToast } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { STAGE_TYPES } from '@/features/tournaments/types';
import { useFormat } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';
import { competitionApi, useCompetitionMutation, useStageCompetitionSettings } from '../api';
import { BRACKET_STAGE_TYPES, isValidBracketRoundKey, useBestOfOptions } from '../format';
import type { BracketBestOfMap, StageCompetitionSettingsDto, StageCompetitionSettingsRequest } from '../types';

interface BracketRow {
  key: string;
  bestOf: string;
}

const SWISS_LIMIT_MAX = 20;

/** '' → null; otherwise the number (NaN when not numeric). */
const toNumber = (v: string): number | null => (v.trim() === '' ? null : Number(v));
const isLimitValid = (n: number | null) => n === null || (Number.isInteger(n) && n >= 1 && n <= SWISS_LIMIT_MAX);

function rowsOf(map: BracketBestOfMap | null): BracketRow[] {
  return Object.entries(map ?? {}).map(([key, bestOf]) => ({ key, bestOf: String(bestOf) }));
}

function mapOf(rows: BracketRow[]): BracketBestOfMap | null {
  const entries = rows.map((r) => [r.key.trim().toUpperCase(), Number(r.bestOf)] as const);
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

function sameMap(a: BracketBestOfMap | null, b: BracketBestOfMap | null): boolean {
  const ea = Object.entries(a ?? {});
  const eb = b ?? {};
  return ea.length === Object.keys(eb).length && ea.every(([k, v]) => eb[k] === v);
}

/** Round keys offered for a new row, in display order. */
function suggestedKeys(stageType: string | undefined): string[] {
  const upper = Array.from({ length: 6 }, (_, i) => `UB-R${i + 1}`);
  const lower = Array.from({ length: 10 }, (_, i) => `LB-R${i + 1}`);
  const single = Array.from({ length: 6 }, (_, i) => `R${i + 1}`);
  if (stageType === 'DoubleElimination') return [...upper, ...lower, 'GF'];
  if (stageType === 'SingleElimination') return [...single, 'GF'];
  return [...upper, ...lower, ...single, 'GF'];
}

/**
 * Per-stage engine options that are not match settings (comp.StageSettings): AutoProgression, QualifiedCount,
 * Swiss "first to N" limits with the decisive Best Of, and the Best Of per bracket round.
 * Every field is sent on save (null clears it on the server).
 */
export function StageSettingsPanel({ stageId, stageType }: { stageId: string; stageType?: string }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const toast = useToast();
  const bestOfOptions = useBestOfOptions(t('competition.stageSettings.bestOfDefault'));
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.CompetitionManage);
  const query = useStageCompetitionSettings(stageId);
  const save = useCompetitionMutation((body: StageCompetitionSettingsRequest) => competitionApi.updateStageSettings(stageId, body));
  const [auto, setAuto] = useState(false);
  const [count, setCount] = useState('');
  const [wins, setWins] = useState('');
  const [losses, setLosses] = useState('');
  const [decisive, setDecisive] = useState('');
  const [rows, setRows] = useState<BracketRow[]>([]);
  const [confirming, setConfirming] = useState(false);

  const reset = (d: StageCompetitionSettingsDto) => {
    setAuto(d.autoProgression);
    setCount(d.qualifiedCount?.toString() ?? '');
    setWins(d.swissWinsToAdvance?.toString() ?? '');
    setLosses(d.swissLossesToEliminate?.toString() ?? '');
    setDecisive(d.swissDecisiveBestOf?.toString() ?? '');
    setRows(rowsOf(d.bracketBestOf));
  };

  useEffect(() => {
    if (query.data) reset(query.data);
  }, [query.data]);

  const keys = useMemo(() => suggestedKeys(stageType), [stageType]);

  if (query.isLoading) return <LoadingState />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const data = query.data!;

  // Which blocks to show: unknown stage type → all of them.
  const known = !!stageType && (STAGE_TYPES as readonly string[]).includes(stageType);
  const showSwiss = !known || stageType === 'Swiss';
  const showBracket = !known || BRACKET_STAGE_TYPES.includes(stageType!);

  const n = toNumber(count);
  const countInvalid = n !== null && (!Number.isInteger(n) || n < 1);
  const w = toNumber(wins);
  const l = toNumber(losses);
  const winsInvalid = !isLimitValid(w);
  const lossesInvalid = !isLimitValid(l);
  const dbo = decisive === '' ? null : Number(decisive);
  const normalizedKeys = rows.map((r) => r.key.trim().toUpperCase());
  const keyError = (i: number): string | undefined => {
    const k = normalizedKeys[i];
    if (!isValidBracketRoundKey(k)) return t('competition.stageSettings.bracketKeyInvalid');
    if (normalizedKeys.indexOf(k) !== i) return t('competition.stageSettings.bracketKeyDuplicate');
    return undefined;
  };
  const rowsInvalid = rows.some((_, i) => keyError(i) !== undefined);
  const bracketMap = mapOf(rows);
  const invalid = countInvalid || winsInvalid || lossesInvalid || rowsInvalid;
  const dirty =
    auto !== data.autoProgression ||
    n !== data.qualifiedCount ||
    w !== data.swissWinsToAdvance ||
    l !== data.swissLossesToEliminate ||
    dbo !== data.swissDecisiveBestOf ||
    !sameMap(bracketMap, data.bracketBestOf);

  const fieldInvalid = (labelKey: string) => t('errors.VALIDATION_FIELD_INVALID', { field: t(labelKey) });
  const limitHint = (key: string) => `${t(key)} ${t('competition.stageSettings.limitRange', { max: SWISS_LIMIT_MAX })}`;

  const addRow = () => {
    const next = keys.find((k) => !normalizedKeys.includes(k)) ?? '';
    setRows((rs) => [...rs, { key: next, bestOf: '3' }]);
  };
  const editRow = (i: number, patch: Partial<BracketRow>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const datalistId = `bracket-round-keys-${stageId}`;

  return (
    <div className="form comp-settings">
      {!canManage && <Alert tone="info">{t('ui.states.readOnly')}</Alert>}
      <Checkbox
        label={t('competition.stageSettings.autoProgression')}
        checked={auto}
        disabled={!canManage}
        onChange={(e) => setAuto(e.target.checked)}
      />
      <p className="subtle">{t('competition.stageSettings.autoProgressionHint')}</p>
      <Input
        label={t('competition.stageSettings.qualifiedCount')}
        hint={t('competition.stageSettings.qualifiedCountHint')}
        type="number"
        min={1}
        optional
        disabled={!canManage}
        value={count}
        onChange={(e) => setCount(e.target.value)}
        error={countInvalid ? fieldInvalid('competition.stageSettings.qualifiedCount') : undefined}
      />

      {showSwiss && (
        <section className="stack-sm comp-settings__block">
          <h3 className="comp-subtitle">{t('competition.stageSettings.swissTitle')}</h3>
          <p className="subtle">{t('competition.stageSettings.swissIntro')}</p>
          <div className="comp-settings__pair">
            <Input
              label={t('competition.stageSettings.swissWinsToAdvance')}
              hint={limitHint('competition.stageSettings.swissWinsToAdvanceHint')}
              type="number"
              min={1}
              max={SWISS_LIMIT_MAX}
              optional
              disabled={!canManage}
              value={wins}
              onChange={(e) => setWins(e.target.value)}
              error={winsInvalid ? fieldInvalid('competition.stageSettings.swissWinsToAdvance') : undefined}
            />
            <Input
              label={t('competition.stageSettings.swissLossesToEliminate')}
              hint={limitHint('competition.stageSettings.swissLossesToEliminateHint')}
              type="number"
              min={1}
              max={SWISS_LIMIT_MAX}
              optional
              disabled={!canManage}
              value={losses}
              onChange={(e) => setLosses(e.target.value)}
              error={lossesInvalid ? fieldInvalid('competition.stageSettings.swissLossesToEliminate') : undefined}
            />
          </div>
          <Select
            label={t('competition.stageSettings.swissDecisiveBestOf')}
            hint={t('competition.stageSettings.swissDecisiveBestOfHint')}
            optional
            disabled={!canManage}
            value={decisive}
            onChange={(e) => setDecisive(e.target.value)}
            options={bestOfOptions}
          />
        </section>
      )}

      {showBracket && (
        <section className="stack-sm comp-settings__block">
          <h3 className="comp-subtitle">{t('competition.stageSettings.bracketTitle')}</h3>
          <p className="subtle">{t('competition.stageSettings.bracketHint')}</p>
          {rows.length === 0 && <p className="muted">{t('competition.stageSettings.bracketEmpty')}</p>}
          <datalist id={datalistId}>
            {keys.map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
          {rows.map((r, i) => (
            <div key={i} className="comp-bo-row">
              <Input
                label={t('competition.stageSettings.bracketRound')}
                list={datalistId}
                autoCapitalize="characters"
                spellCheck={false}
                disabled={!canManage}
                value={r.key}
                onChange={(e) => editRow(i, { key: e.target.value })}
                onBlur={(e) => editRow(i, { key: e.target.value.trim().toUpperCase() })}
                error={keyError(i)}
              />
              <Select
                label={t('competition.stageSettings.bracketBestOf')}
                disabled={!canManage}
                value={r.bestOf}
                onChange={(e) => editRow(i, { bestOf: e.target.value })}
                options={bestOfOptions.filter((o) => o.value !== '')}
              />
              {canManage && (
                <Button
                  size="sm"
                  variant="ghost"
                  iconOnly
                  icon="x"
                  label={t('competition.stageSettings.bracketRemove')}
                  onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                />
              )}
            </div>
          ))}
          {canManage && (
            <div className="row">
              <Button size="sm" variant="ghost" icon="plus" onClick={addRow}>
                {t('competition.stageSettings.bracketAdd')}
              </Button>
            </div>
          )}
        </section>
      )}

      <p className="subtle">
        {data.updatedAt ? t('competition.stageSettings.updatedAt', { at: fmt.dateTime(data.updatedAt) }) : t('competition.stageSettings.neverUpdated')}
      </p>
      {canManage && (
        <div className="row">
          <Button variant="primary" disabled={!dirty || invalid} onClick={() => setConfirming(true)}>
            {t('common.save')}
          </Button>
          {dirty && (
            <Button variant="ghost" onClick={() => reset(data)}>
              {t('common.cancel')}
            </Button>
          )}
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        tone="primary"
        title={t('competition.stageSettings.confirmTitle')}
        message={t('competition.stageSettings.confirmMessage')}
        onConfirm={async (reason) => {
          await save.mutateAsync({
            autoProgression: auto,
            qualifiedCount: n,
            swissWinsToAdvance: w,
            swissLossesToEliminate: l,
            swissDecisiveBestOf: dbo,
            bracketBestOf: bracketMap,
            reason,
          });
          toast.success(t('competition.stageSettings.saved'));
        }}
        onClose={() => setConfirming(false)}
      />
    </div>
  );
}

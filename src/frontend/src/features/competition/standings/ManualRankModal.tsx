import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, ErrorAlert, Modal, TextArea } from '@/components/ui';
import { isApiError } from '@/lib/api/errors';
import { competitionApi } from '../api';
import { TeamCell } from '../components/TeamCell';
import { QUALIFICATION_TONE, useCompetitionLabels } from '../labels';
import type { ManualRankItem, RankingChangeResult, StandingsTableDto } from '../types';

/**
 * Manual Ranking editor (§34): rank inputs (empty = automatic), move up/down, mandatory preview of the
 * impact before saving, mandatory reason, optimistic concurrency with `expectedVersion` (409 → reload).
 */
export function ManualRankModal({
  open,
  table,
  onClose,
  onSaved,
  onConflict,
}: {
  open: boolean;
  table: StandingsTableDto;
  onClose: () => void;
  onSaved: (result: RankingChangeResult) => void;
  onConflict: () => Promise<unknown> | void;
}) {
  const { t } = useTranslation();
  const labels = useCompetitionLabels();
  const max = table.rows.length;

  const [order, setOrder] = useState<string[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [preview, setPreview] = useState<RankingChangeResult | null>(null);
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState<'preview' | 'save' | null>(null);

  // Initialise once per opening (later refetches must not wipe the user's input).
  useEffect(() => {
    if (!open) return;
    const sorted = [...table.rows].sort((a, b) => a.effectiveRank - b.effectiveRank);
    setOrder(sorted.map((r) => r.teamId));
    setValues(Object.fromEntries(sorted.map((r) => [r.teamId, r.manualRank?.toString() ?? ''])));
    setReason('');
    setTouched(false);
    setPreview(null);
    setPreviewKey(null);
    setError(null);
    setConflict(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const byId = useMemo(() => new Map(table.rows.map((r) => [r.teamId, r])), [table.rows]);

  const parsed = (id: string): number | null => {
    const v = values[id]?.trim();
    if (!v) return null;
    const n = Number(v);
    return Number.isInteger(n) ? n : NaN;
  };

  const invalid = order.filter((id) => {
    const n = parsed(id);
    return n !== null && (Number.isNaN(n) || n < 1 || n > max);
  });
  const used = order.map(parsed).filter((n): n is number => n !== null && !Number.isNaN(n));
  const duplicates = new Set(used.filter((n, i) => used.indexOf(n) !== i));

  const changes: ManualRankItem[] = order
    .filter((id) => (byId.get(id)?.manualRank ?? null) !== parsed(id))
    .map((id) => ({ teamId: id, manualRank: parsed(id) }));
  const changeKey = JSON.stringify(changes);
  const reasonMissing = reason.trim().length === 0;
  const blocked = invalid.length > 0 || duplicates.size > 0 || changes.length === 0;
  const previewFresh = preview !== null && previewKey === changeKey;

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    [next[index], next[target]] = [next[target], next[index]];
    setOrder(next);
    // Moving assigns manual ranks following the displayed order.
    setValues(Object.fromEntries(next.map((id, i) => [id, String(i + 1)])));
  };

  const fillFromOrder = () => setValues(Object.fromEntries(order.map((id, i) => [id, String(i + 1)])));
  const clearAll = () => setValues(Object.fromEntries(order.map((id) => [id, ''])));

  const run = async (mode: 'preview' | 'save') => {
    setTouched(true);
    if (blocked || reasonMissing) return;
    setBusy(mode);
    setError(null);
    try {
      const result = await competitionApi.setManualRanks(table.id!, {
        ranks: changes,
        reason: reason.trim(),
        preview: mode === 'preview',
        expectedVersion: table.version,
      });
      if (mode === 'preview') {
        setPreview(result);
        setPreviewKey(changeKey);
        setConflict(false);
      } else {
        onSaved(result);
        onClose();
      }
    } catch (e) {
      setError(e);
      if (isApiError(e) && e.isConflict) {
        setConflict(true);
        setPreview(null);
        setPreviewKey(null);
        await onConflict();
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      open={open}
      size="lg"
      title={t('competition.manualRank.title')}
      onClose={onClose}
      busy={busy !== null}
      footer={
        <>
          <Button onClick={onClose} disabled={busy !== null}>
            {t('common.cancel')}
          </Button>
          <Button icon="eye" loading={busy === 'preview'} disabled={busy !== null} onClick={() => void run('preview')}>
            {t('competition.manualRank.preview')}
          </Button>
          <Button variant="primary" loading={busy === 'save'} disabled={busy !== null || !previewFresh} onClick={() => void run('save')}>
            {t('competition.manualRank.save')}
          </Button>
        </>
      }
    >
      <div className="stack">
        <p className="muted">{t('competition.manualRank.intro', { max })}</p>
        {conflict && <Alert tone="warning">{t('ui.states.conflict')}</Alert>}
        <div className="row">
          <Button size="sm" variant="ghost" onClick={fillFromOrder}>
            {t('competition.manualRank.fillFromOrder')}
          </Button>
          <Button size="sm" variant="ghost" onClick={clearAll}>
            {t('competition.manualRank.clearAll')}
          </Button>
          <span className="subtle">{t('competition.manualRank.version', { version: table.version })}</span>
        </div>
        <div className="table-wrap">
          <table className="table comp-manual-table">
            <thead>
              <tr>
                <th>{t('competition.manualRank.order')}</th>
                <th>{t('competition.standings.columns.team')}</th>
                <th className="num">{t('competition.standings.columnsLong.calc')}</th>
                <th className="num">{t('competition.standings.columnsLong.official')}</th>
                <th>{t('competition.manualRank.newManual')}</th>
              </tr>
            </thead>
            <tbody>
              {order.map((id, i) => {
                const r = byId.get(id);
                if (!r) return null;
                const n = parsed(id);
                const bad = invalid.includes(id) || (n !== null && duplicates.has(n));
                return (
                  <tr key={id}>
                    <td className="nowrap">
                      <Button size="sm" variant="ghost" iconOnly icon="chevronDown" className="comp-up" label={t('competition.manualRank.moveUp')} disabled={i === 0} onClick={() => move(i, -1)} />
                      <Button size="sm" variant="ghost" iconOnly icon="chevronDown" label={t('competition.manualRank.moveDown')} disabled={i === order.length - 1} onClick={() => move(i, 1)} />
                    </td>
                    <td>
                      <TeamCell team={r.team} />
                    </td>
                    <td className="num">{r.calculatedRank}</td>
                    <td className="num">{r.officialRank ?? '—'}</td>
                    <td>
                      <input
                        className={`input comp-rank-input${bad ? ' input--invalid' : ''}`}
                        type="number"
                        min={1}
                        max={max}
                        inputMode="numeric"
                        aria-label={t('competition.manualRank.inputLabel', { team: r.team.shortName ?? r.team.code ?? '' })}
                        placeholder={t('competition.manualRank.auto')}
                        value={values[id] ?? ''}
                        onChange={(e) => setValues((v) => ({ ...v, [id]: e.target.value }))}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {invalid.length > 0 && <Alert tone="danger">{t('errors.STANDINGS_MANUAL_RANK_OUT_OF_RANGE', { max })}</Alert>}
        {duplicates.size > 0 && <Alert tone="danger">{t('errors.STANDINGS_MANUAL_RANK_DUPLICATE')}</Alert>}
        {touched && changes.length === 0 && <Alert tone="info">{t('competition.manualRank.noChanges')}</Alert>}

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

        {preview && (
          <div className="stack-sm">
            <h3 className="comp-subtitle">
              {t('competition.manualRank.impactTitle')}
              {!previewFresh && <Badge tone="warning">{t('competition.manualRank.previewStale')}</Badge>}
            </h3>
            {preview.warnings.map((w) => (
              <Alert key={w} tone="warning">
                {labels.warning(w)}
              </Alert>
            ))}
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('competition.standings.columns.team')}</th>
                    <th className="num">{t('competition.standings.columnsLong.calc')}</th>
                    <th className="num">{t('competition.manualRank.manualChange')}</th>
                    <th className="num">{t('competition.manualRank.effectiveChange')}</th>
                    <th>{t('competition.manualRank.qualificationChange')}</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.impact.map((i) => {
                    const moved = i.previousEffectiveRank !== i.newEffectiveRank;
                    const qualChanged = i.previousQualification !== i.projectedQualification;
                    return (
                      <tr key={i.teamId} className={moved || qualChanged ? 'table__row--highlight' : undefined}>
                        <td>
                          <TeamCell team={byId.get(i.teamId)?.team} />
                        </td>
                        <td className="num">{i.calculatedRank}</td>
                        <td className="num">
                          {i.previousManualRank ?? '—'} → {i.newManualRank ?? '—'}
                        </td>
                        <td className="num">
                          {i.previousEffectiveRank} → <strong>{i.newEffectiveRank}</strong>
                        </td>
                        <td>
                          <Badge tone={QUALIFICATION_TONE[i.previousQualification]}>{labels.qualification(i.previousQualification)}</Badge>
                          {qualChanged && (
                            <>
                              {' → '}
                              <Badge tone={QUALIFICATION_TONE[i.projectedQualification]}>{labels.qualification(i.projectedQualification)}</Badge>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {!previewFresh && !blocked && <p className="subtle">{t('competition.manualRank.previewRequired')}</p>}
        <ErrorAlert error={error} />
      </div>
    </Modal>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Checkbox, ErrorAlert, Modal } from '@/components/ui';
import { heroesApi } from './api';
import { suggestHero, type GameHeroRow } from './gameHeroIds';
import type { HeroDto } from './types';

export interface GameHeroIdsDialogProps {
  open: boolean;
  fileName: string;
  rows: GameHeroRow[];
  heroes: HeroDto[];
  onClose: () => void;
  onSaved: (changed: number) => void;
}

type Status = 'new' | 'same' | 'changed' | 'none';

/** Review of the game's hero list matched to the catalog by name; saves the game hero ids that change. */
export function GameHeroIdsDialog({ open, fileName, rows, heroes, onClose, onSaved }: GameHeroIdsDialogProps) {
  const { t } = useTranslation();
  const [choice, setChoice] = useState<string[]>([]);
  const [onlyReview, setOnlyReview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!open) return;
    // A hero already linked to this game id stays the suggestion; otherwise match by name.
    setChoice(rows.map((r) => heroes.find((h) => h.gameHeroId === r.gameId)?.id ?? suggestHero(r.name, heroes)?.id ?? ''));
    setOnlyReview(false);
    setError(null);
  }, [open, rows, heroes]);

  const sorted = useMemo(() => [...heroes].sort((a, b) => a.defaultName.localeCompare(b.defaultName) || a.code.localeCompare(b.code)), [heroes]);
  const byId = useMemo(() => new Map(heroes.map((h) => [h.id, h])), [heroes]);

  const statusOf = (i: number): Status => {
    const hero = byId.get(choice[i] ?? '');
    if (!hero) return 'none';
    if (hero.gameHeroId === rows[i].gameId) return 'same';
    return hero.gameHeroId == null ? 'new' : 'changed';
  };
  const statuses = rows.map((_, i) => statusOf(i));
  const chosen = choice.filter(Boolean);
  const twice = new Set(chosen.filter((id, i) => chosen.indexOf(id) !== i));
  const notInFile = heroes.filter((h) => !choice.includes(h.id));
  const count = (s: Status) => statuses.filter((x) => x === s).length;
  const toSave = rows.flatMap((r, i) => (statuses[i] === 'new' || statuses[i] === 'changed' ? [{ heroId: choice[i], gameHeroId: r.gameId }] : []));

  const save = async () => {
    if (twice.size > 0 || toSave.length === 0) return;
    setSaving(true);
    setError(null);
    try {
      const result = await heroesApi.setGameIds(toSave, t('heroes.gameIds.reason', { file: fileName }));
      onSaved(result.changed);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const tone: Record<Status, 'success' | 'neutral' | 'warning' | 'danger'> = { new: 'success', same: 'neutral', changed: 'warning', none: 'danger' };
  const visible = rows.map((r, i) => ({ r, i })).filter(({ i }) => !onlyReview || statuses[i] !== 'same' || twice.has(choice[i]));

  return (
    <Modal
      open={open}
      size="lg"
      title={t('heroes.gameIds.title')}
      onClose={onClose}
      busy={saving}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" icon="check" loading={saving} disabled={twice.size > 0 || toSave.length === 0} onClick={() => void save()}>
            {t('heroes.gameIds.save', { count: toSave.length })}
          </Button>
        </>
      }
    >
      <div className="stack-sm">
        <div className="subtle">{t('heroes.gameIds.hint', { file: fileName })}</div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <Badge tone="success">{t('heroes.gameIds.countNew', { count: count('new') })}</Badge>
          <Badge tone="warning">{t('heroes.gameIds.countChanged', { count: count('changed') })}</Badge>
          <Badge tone="neutral">{t('heroes.gameIds.countSame', { count: count('same') })}</Badge>
          <Badge tone="danger">{t('heroes.gameIds.countNone', { count: count('none') })}</Badge>
        </div>
        {twice.size > 0 && (
          <Alert tone="danger">
            {t('heroes.gameIds.twice', { names: [...twice].map((id) => byId.get(id)?.defaultName ?? id).join(', ') })}
          </Alert>
        )}
        {notInFile.length > 0 && (
          <Alert tone="info">{t('heroes.gameIds.notInFile', { count: notInFile.length, names: notInFile.map((h) => h.defaultName).join(', ') })}</Alert>
        )}
        <Checkbox label={t('heroes.gameIds.onlyReview')} checked={onlyReview} onChange={(e) => setOnlyReview(e.target.checked)} />
        <div className="hero-gameids">
          <table className="hero-gameids__table">
            <thead>
              <tr>
                <th>{t('heroes.gameIds.gameId')}</th>
                <th>{t('heroes.gameIds.fileName')}</th>
                <th>{t('heroes.gameIds.hero')}</th>
                <th>{t('heroes.gameIds.status')}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(({ r, i }) => {
                const hero = byId.get(choice[i] ?? '');
                return (
                  <tr key={`${r.gameId}-${i}`} className={twice.has(choice[i]) ? 'hero-gameids__row--error' : undefined}>
                    <td className="nowrap">{r.gameId}</td>
                    <td>{r.name}</td>
                    <td>
                      <select
                        className="select"
                        aria-label={`${r.gameId} ${r.name}`}
                        value={choice[i] ?? ''}
                        onChange={(e) => setChoice((list) => list.map((x, j) => (j === i ? e.target.value : x)))}
                      >
                        <option value="">{t('heroes.gameIds.skip')}</option>
                        {sorted.map((h) => (
                          <option key={h.id} value={h.id}>
                            {h.defaultName}
                            {h.defaultName !== h.code ? ` (${h.code})` : ''}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="nowrap">
                      <Badge tone={tone[statuses[i]]}>
                        {statuses[i] === 'changed'
                          ? t('heroes.gameIds.statusChanged', { from: hero?.gameHeroId })
                          : t(`heroes.gameIds.status_${statuses[i]}`)}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <ErrorAlert error={error} />
      </div>
    </Modal>
  );
}

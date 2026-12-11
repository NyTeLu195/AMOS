import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Icon, Modal, Segmented, useToast, type BadgeTone } from '@/components/ui';
import { useErrorText, useFormat } from '@/i18n/helpers';
import { matchesApi } from '../api';
import { matchKeys, type HeroCatalog } from '../hooks';
import { teamName } from '../selectors';
import type { BanCheckConfidence, BanCheckDetail, BanCheckScan, BanCheckView, Guid, MatchSummaryDto } from '../types';
import { HeroAvatar, HeroChips } from './HeroAvatar';
import { HeroPicker } from './HeroPicker';
import { ImageCropper } from './ImageCropper';
import { TeamLogo } from './TeamLogo';

const MAX_IMAGES = 4;
const MAX_BYTES = 10 * 1024 * 1024;

type MatchTeams = Pick<MatchSummaryDto, 'id' | 'teamAId' | 'teamAName' | 'teamBId' | 'teamBName'> &
  Partial<Pick<MatchSummaryDto, 'teamALogo' | 'teamBLogo'>>;

const CONFIDENCE_TONE: Record<BanCheckConfidence, BadgeTone> = { Certain: 'success', Likely: 'info', Unsure: 'warning' };

export interface BanCheckDialogProps {
  open: boolean;
  onClose: () => void;
  match: MatchTeams;
  catalog: HeroCatalog;
  defaultTeamId?: Guid | null;
}

/**
 * Ban screen check (ADR-057): screenshots of one team's in-game "Ban heroes" list → the server recognises each hero tile
 * → staff confirm / correct the tiles → the result (correct, missing, extra) is saved for the referees. Images can be
 * chosen, dropped or pasted (Ctrl+V).
 */
export function BanCheckDialog({ open, onClose, match, catalog, defaultTeamId }: BanCheckDialogProps) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const toast = useToast();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [teamId, setTeamId] = useState<Guid>(defaultTeamId ?? match.teamAId);
  const [images, setImages] = useState<{ file: File; preview: string; cropped?: boolean }[]>([]);
  /** Image being cropped (index), shown in place of the image list. */
  const [cropping, setCropping] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [scan, setScan] = useState<BanCheckScan | null>(null);
  const [choices, setChoices] = useState<Record<number, string>>({});
  const [reviewed, setReviewed] = useState<Set<number>>(new Set());
  const [added, setAdded] = useState<Guid[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const reset = () => {
    images.forEach((i) => URL.revokeObjectURL(i.preview));
    setImages([]);
    setCropping(null);
    setScan(null);
    setChoices({});
    setReviewed(new Set());
    setAdded([]);
    setError(null);
    setNote('');
  };

  useEffect(() => {
    if (open) setTeamId(defaultTeamId ?? match.teamAId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultTeamId]);

  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const addFiles = (files: File[]) => {
    const list = files.filter((f) => f.type.startsWith('image/'));
    if (list.length === 0) return;
    setNote('');
    const tooBig = list.filter((f) => f.size > MAX_BYTES);
    const ok = list.filter((f) => f.size <= MAX_BYTES);
    const room = MAX_IMAGES - images.length;
    if (tooBig.length > 0) setNote(t('matches.banCheck.tooBig'));
    else if (ok.length > room) setNote(t('matches.banCheck.tooMany', { max: MAX_IMAGES }));
    setImages((cur) => [...cur, ...ok.slice(0, Math.max(0, room)).map((file) => ({ file, preview: URL.createObjectURL(file) }))]);
    if (fileRef.current) fileRef.current.value = '';
  };

  const applyCrop = (i: number, blob: Blob) => {
    setImages((cur) =>
      cur.map((img, k) => {
        if (k !== i) return img;
        URL.revokeObjectURL(img.preview);
        const file = new File([blob], (img.file.name || 'image').replace(/\.[^.]+$/, '') + '-crop.png', { type: 'image/png' });
        return { file, preview: URL.createObjectURL(file), cropped: true };
      }),
    );
    setCropping(null);
  };

  const removeImage = (i: number) =>
    setImages((cur) => {
      URL.revokeObjectURL(cur[i].preview);
      return cur.filter((_, k) => k !== i);
    });

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    if (scan) return;
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    e.preventDefault();
    addFiles(files);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    addFiles(Array.from(e.dataTransfer.files));
  };

  const runScan = async () => {
    if (images.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await matchesApi.scanBanCheck(match.id, teamId, images.map((i) => i.file));
      setScan(result);
      setChoices(Object.fromEntries(result.tiles.map((x) => [x.index, x.heroId ?? ''])));
      setReviewed(new Set());
      setAdded([]);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  // ------------------------------------------------------------------ live comparison
  const expected = useMemo(() => new Set(scan?.expectedHeroIds ?? []), [scan]);
  const found = useMemo(() => {
    const ids = new Set<Guid>(added);
    for (const id of Object.values(choices)) if (id) ids.add(id);
    return ids;
  }, [choices, added]);
  const missing = [...expected].filter((id) => !found.has(id));
  const extra = [...found].filter((id) => !expected.has(id));
  const matched = [...found].filter((id) => expected.has(id));
  const unsure = scan?.tiles.filter((x) => x.confidence === 'Unsure' && !reviewed.has(x.index)).length ?? 0;
  const duplicates = useMemo(() => {
    const seen = new Map<string, number>();
    for (const id of Object.values(choices)) if (id) seen.set(id, (seen.get(id) ?? 0) + 1);
    return new Set([...seen.entries()].filter(([, n]) => n > 1).map(([id]) => id));
  }, [choices]);

  const nameOf = (id: Guid) => catalog.get(id)?.name ?? '?';

  const choose = (index: number, heroId: string) => {
    setChoices((c) => ({ ...c, [index]: heroId }));
    setReviewed((r) => new Set(r).add(index));
  };

  const save = async () => {
    if (!scan || busy || unsure > 0) return;
    setBusy(true);
    setError(null);
    try {
      const result = await matchesApi.confirmBanCheck(match.id, scan.checkId, {
        tiles: scan.tiles.map((x) => ({ index: x.index, heroId: choices[x.index] || null })),
        addedHeroIds: added,
      });
      // The page may hold the match id in another letter case (URL): match the live snapshot query case-insensitively.
      void queryClient.invalidateQueries({
        predicate: (q) => q.queryKey[0] === matchKeys.all[0] && q.queryKey[1] === 'live' && String(q.queryKey[2]).toLowerCase() === match.id.toLowerCase(),
      });
      const team = teamName(match, result.teamId);
      if (result.isCorrect) toast.success(t('matches.banCheck.savedOk', { team }));
      else toast.warning(t('matches.banCheck.savedWrong', { team, missing: result.missingHeroIds.length, extra: result.extraHeroIds.length }));
      reset();
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const teamOptions = [match.teamAId, match.teamBId].map((id) => ({ value: id, label: teamName(match, id) }));

  const footer = scan ? (
    <>
      <Button variant="ghost" icon="chevronLeft" disabled={busy} onClick={() => setScan(null)}>
        {t('matches.banCheck.back')}
      </Button>
      <Button variant="primary" icon="check" loading={busy} disabled={unsure > 0} onClick={() => void save()}>
        {t('matches.banCheck.save')}
      </Button>
    </>
  ) : (
    <>
      <Button variant="ghost" disabled={busy} onClick={close}>
        {t('common.cancel')}
      </Button>
      <Button variant="primary" icon="search" loading={busy} disabled={images.length === 0 || cropping !== null} onClick={() => void runScan()}>
        {t('matches.banCheck.scan')}
      </Button>
    </>
  );

  return (
    <Modal open={open} title={t('matches.banCheck.title')} onClose={close} size="lg" busy={busy} footer={footer}>
      <div className="ban-check" onPaste={onPaste}>
        {!scan ? (
          <>
            <div className="field">
              <span className="field__label">{t('matches.banCheck.team')}</span>
              <Segmented value={teamId} onChange={setTeamId} options={teamOptions} aria-label={t('matches.banCheck.team')} />
            </div>
            {cropping !== null && images[cropping] ? (
              <ImageCropper file={images[cropping].file} onCancel={() => setCropping(null)} onApply={(blob) => applyCrop(cropping, blob)} />
            ) : (
            <div
              className={`ban-check__drop${dragOver ? ' ban-check__drop--over' : ''}`}
              onDragOver={(e) => {
                if (!Array.from(e.dataTransfer.types).includes('Files')) return;
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
            >
              {images.length > 0 && (
                <div className="ban-check__shots">
                  {images.map((img, i) => (
                    <div key={img.preview} className="ban-check__shot-wrap">
                      <div className="ban-check__shot">
                        <img src={img.preview} alt="" />
                        <button type="button" className="ban-check__shot-remove" aria-label={t('matches.banCheck.removeImage')} onClick={() => removeImage(i)}>
                          <Icon name="x" size={14} />
                        </button>
                        {img.cropped && <span className="ban-check__shot-tag">{t('matches.banCheck.cropped')}</span>}
                      </div>
                      <Button size="sm" variant="ghost" icon="maximize" onClick={() => setCropping(i)}>
                        {t('matches.banCheck.crop')}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => addFiles(Array.from(e.target.files ?? []))} />
              <Button size="sm" icon={images.length > 0 ? 'plus' : 'file'} disabled={images.length >= MAX_IMAGES} onClick={() => fileRef.current?.click()}>
                {images.length > 0 ? t('matches.banCheck.addImage') : t('matches.banCheck.chooseImage')}
              </Button>
              <div className="field__hint">{t('matches.banCheck.imageHint', { max: MAX_IMAGES })}</div>
              {note && <div className="field__error">{note}</div>}
            </div>
            )}
          </>
        ) : (
          <>
            <div className="ban-check__intro">
              <strong>
                {t('matches.banCheck.scanTitle', { team: teamName(match, scan.teamId), game: scan.gameNumber })}
              </strong>
              <span className="subtle">
                {scan.globalBanPickApplied ? t('matches.banCheck.expectedGbp', { count: scan.expectedHeroIds.length }) : t('matches.banCheck.expectedLocked', { count: scan.expectedHeroIds.length })}
              </span>
            </div>

            <div className="ban-check__summary">
              <Badge tone="success">{t('matches.banCheck.matched', { count: matched.length, total: expected.size })}</Badge>
              <Badge tone={missing.length ? 'danger' : 'neutral'}>{t('matches.banCheck.missing', { count: missing.length })}</Badge>
              <Badge tone={extra.length ? 'danger' : 'neutral'}>{t('matches.banCheck.extra', { count: extra.length })}</Badge>
              {unsure > 0 && <Badge tone="warning">{t('matches.banCheck.unsure', { count: unsure })}</Badge>}
            </div>
            {missing.length > 0 && (
              <div className="ban-check__diff">
                <span className="ban-check__diff-label">{t('matches.banCheck.missingLabel')}</span>
                <HeroChips heroIds={missing} catalog={catalog} />
              </div>
            )}
            {extra.length > 0 && (
              <div className="ban-check__diff">
                <span className="ban-check__diff-label">{t('matches.banCheck.extraLabel')}</span>
                <HeroChips heroIds={extra} catalog={catalog} />
              </div>
            )}

            <p className="subtle ban-check__help">{t('matches.banCheck.reviewHelp')}</p>
            <ul className="ban-check__tiles">
              {scan.tiles.map((tile) => {
                const value = choices[tile.index] ?? '';
                const state = !value ? 'none' : duplicates.has(value) ? 'dup' : expected.has(value) ? 'ok' : 'extra';
                const needsReview = tile.confidence === 'Unsure' && !reviewed.has(tile.index);
                const candidateIds = tile.candidates.map((c) => c.heroId);
                return (
                  <li key={tile.index} className={`ban-check__tile ban-check__tile--${state}${needsReview ? ' ban-check__tile--review' : ''}`}>
                    <div className="ban-check__pair">
                      <img className="ban-check__crop" src={tile.cropDataUrl} alt="" width={64} height={64} />
                      <HeroAvatar hero={catalog.get(value)} size={64} />
                    </div>
                    <HeroPicker
                      catalog={catalog}
                      value={value}
                      onChange={(id) => choose(tile.index, id)}
                      suggestions={candidateIds}
                      suggestionsLabel={t('matches.banCheck.closest')}
                      marked={expected}
                      markedLabel={t('matches.banCheck.mustBan')}
                      noneLabel={t('matches.banCheck.notAHero')}
                      aria-label={t('matches.banCheck.tileHero', { n: tile.index + 1 })}
                    />
                    <div className="ban-check__tile-foot">
                      <Badge tone={CONFIDENCE_TONE[tile.confidence]}>{t(`matches.banCheck.confidence.${tile.confidence}`)}</Badge>
                      {needsReview && (
                        <Button size="sm" variant="ghost" icon="check" onClick={() => setReviewed((r) => new Set(r).add(tile.index))}>
                          {t('matches.banCheck.looksRight')}
                        </Button>
                      )}
                      {state === 'dup' && <span className="field__error">{t('matches.banCheck.duplicate')}</span>}
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="ban-check__added">
              <span className="field__label">{t('matches.banCheck.addMissed')}</span>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <HeroPicker
                  catalog={catalog}
                  value=""
                  onChange={(id) => id && setAdded((a) => (a.includes(id) ? a : [...a, id]))}
                  suggestions={missing}
                  suggestionsLabel={t('matches.banCheck.missingLabel')}
                  marked={expected}
                  markedLabel={t('matches.banCheck.mustBan')}
                  exclude={found}
                  placeholder={t('matches.banCheck.addMissedPick')}
                  aria-label={t('matches.banCheck.addMissed')}
                />
                {added.map((id) => (
                  <Button key={id} size="sm" variant="ghost" icon="x" onClick={() => setAdded((a) => a.filter((x) => x !== id))}>
                    {nameOf(id)}
                  </Button>
                ))}
              </div>
            </div>
            {unsure > 0 && <div className="field__hint">{t('matches.banCheck.reviewFirst', { count: unsure })}</div>}
          </>
        )}
        {error ? <div className="field__error">{errorText(error)}</div> : null}
      </div>
    </Modal>
  );
}

/** Screenshots of a saved check, loaded on demand (protected files). */
function CheckScreenshots({ matchId, check }: { matchId: Guid; check: BanCheckView }) {
  const { t } = useTranslation();
  const [urls, setUrls] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => () => urls?.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  if (check.screenshotCount === 0) return null;
  if (!urls)
    return (
      <Button
        size="sm"
        variant="ghost"
        icon="image"
        loading={loading}
        onClick={() => {
          setLoading(true);
          void Promise.all(Array.from({ length: check.screenshotCount }, (_, i) => matchesApi.banCheckScreenshot(matchId, check.id, i)))
            .then((blobs) => setUrls(blobs.map((b) => URL.createObjectURL(b))))
            .finally(() => setLoading(false));
        }}
      >
        {t('matches.banCheck.showScreenshots', { count: check.screenshotCount })}
      </Button>
    );
  return (
    <div className="ban-check__shots">
      {urls.map((u) => (
        <a key={u} className="ban-check__shot" href={u} target="_blank" rel="noreferrer">
          <img src={u} alt="" />
        </a>
      ))}
    </div>
  );
}

/** A saved check as it was reviewed: the tiles with the hero chosen (and the one suggested when it was corrected). */
function BanCheckReview({ match, check, catalog, onClose }: { match: MatchTeams; check: BanCheckView; catalog: HeroCatalog; onClose: () => void }) {
  const { t } = useTranslation();
  const format = useFormat();
  const errorText = useErrorText();
  const [detail, setDetail] = useState<BanCheckDetail | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let alive = true;
    matchesApi
      .banCheckDetail(match.id, check.id)
      .then((d) => alive && setDetail(d))
      .catch((err) => alive && setError(err));
    return () => {
      alive = false;
    };
  }, [match.id, check.id]);

  const c = detail?.check ?? check;
  const expected = new Set(c.expectedHeroIds);
  const matched = c.foundHeroIds.filter((id) => expected.has(id));
  return (
    <Modal open title={t('matches.banCheck.reviewTitle')} onClose={onClose} size="lg" footer={<Button onClick={onClose}>{t('common.close')}</Button>}>
      <div className="ban-check">
        <div className="ban-check__intro">
          <strong>{t('matches.banCheck.scanTitle', { team: teamName(match, c.teamId), game: c.gameNumber })}</strong>
          <span className="subtle">
            {t('matches.banCheck.checkedBy', { game: c.gameNumber, by: c.checkedByName ?? '—', at: format.dateTime(c.checkedAt) })}
            {' · '}
            {c.globalBanPickApplied ? t('matches.banCheck.expectedGbp', { count: c.expectedHeroIds.length }) : t('matches.banCheck.expectedLocked', { count: c.expectedHeroIds.length })}
          </span>
        </div>
        <div className="ban-check__summary">
          <Badge tone={c.isCorrect ? 'success' : 'danger'} dot>
            {c.isCorrect ? t('matches.banCheck.status.ok') : t('matches.banCheck.status.wrong')}
          </Badge>
          <Badge tone="success">{t('matches.banCheck.matched', { count: matched.length, total: expected.size })}</Badge>
          <Badge tone={c.missingHeroIds.length ? 'danger' : 'neutral'}>{t('matches.banCheck.missing', { count: c.missingHeroIds.length })}</Badge>
          <Badge tone={c.extraHeroIds.length ? 'danger' : 'neutral'}>{t('matches.banCheck.extra', { count: c.extraHeroIds.length })}</Badge>
          {c.outdated && <Badge tone="warning">{t('matches.banCheck.status.outdated')}</Badge>}
        </div>
        {c.missingHeroIds.length > 0 && (
          <div className="ban-check__diff">
            <span className="ban-check__diff-label">{t('matches.banCheck.missingLabel')}</span>
            <HeroChips heroIds={c.missingHeroIds} catalog={catalog} />
          </div>
        )}
        {c.extraHeroIds.length > 0 && (
          <div className="ban-check__diff">
            <span className="ban-check__diff-label">{t('matches.banCheck.extraLabel')}</span>
            <HeroChips heroIds={c.extraHeroIds} catalog={catalog} />
          </div>
        )}

        {error ? (
          <div className="field__error">{errorText(error)}</div>
        ) : !detail ? (
          <div className="subtle">{t('common.loading')}</div>
        ) : detail.tiles.length === 0 ? (
          <div className="subtle">{t('matches.banCheck.noTilesKept')}</div>
        ) : (
          <ul className="ban-check__tiles">
            {detail.tiles.map((tile) => {
              const id = tile.heroId ?? '';
              const state = !id ? 'none' : expected.has(id) ? 'ok' : 'extra';
              const corrected = tile.suggestedHeroId !== tile.heroId;
              return (
                <li key={tile.index} className={`ban-check__tile ban-check__tile--${state}`}>
                  <div className="ban-check__pair">
                    {tile.cropDataUrl ? <img className="ban-check__crop" src={tile.cropDataUrl} alt="" width={64} height={64} /> : <span className="ban-check__crop" />}
                    <HeroAvatar hero={catalog.get(id)} size={64} />
                  </div>
                  <strong className="ban-check__tile-name">{id ? (catalog.get(id)?.name ?? '?') : t('matches.banCheck.notAHero')}</strong>
                  <div className="ban-check__tile-foot">
                    <Badge tone={CONFIDENCE_TONE[tile.confidence]}>{t(`matches.banCheck.confidence.${tile.confidence}`)}</Badge>
                    {corrected && (
                      <span className="subtle">
                        {t('matches.banCheck.correctedFrom', { hero: tile.suggestedHeroId ? (catalog.get(tile.suggestedHeroId)?.name ?? '?') : '—' })}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {detail && detail.addedHeroIds.length > 0 && (
          <div className="ban-check__diff">
            <span className="ban-check__diff-label">{t('matches.banCheck.addedByHand')}</span>
            <HeroChips heroIds={detail.addedHeroIds} catalog={catalog} />
          </div>
        )}
        <CheckScreenshots matchId={match.id} check={c} />
      </div>
    </Modal>
  );
}

export interface BanCheckResultsProps {
  checks: BanCheckView[] | null | undefined;
  match: MatchTeams;
  catalog: HeroCatalog;
  /** Number of the latest game: older checks are not shown. */
  gameNumber: number | null;
  /** Show the "Check" buttons (permission Matches.CheckBanScreen). */
  canCheck: boolean;
}

/**
 * Latest ban screen check of each team for the current game (ADR-057): correct / wrong (missing, extra heroes), who
 * checked and when, with the screenshots. Flagged "check again" when the expected list changed since.
 */
export function BanCheckResults({ checks, match, catalog, gameNumber, canCheck }: BanCheckResultsProps) {
  const { t } = useTranslation();
  const format = useFormat();
  const [dialogTeam, setDialogTeam] = useState<Guid | null>(null);
  const [reviewing, setReviewing] = useState<BanCheckView | null>(null);
  const teams: Guid[] = [match.teamAId, match.teamBId];
  const logoOf = (id: Guid) => (id === match.teamAId ? match.teamALogo : match.teamBLogo);

  return (
    <div className="ban-check-results">
      <p className="subtle">{t('matches.banCheck.intro')}</p>
      <div className="ban-check-results__teams">
        {teams.map((teamId) => {
          const check = (checks ?? []).find((c) => c.teamId === teamId && (gameNumber === null || c.gameNumber === gameNumber));
          const status = !check
            ? { tone: 'neutral' as const, text: t('matches.banCheck.status.none') }
            : check.outdated
              ? { tone: 'warning' as const, text: t('matches.banCheck.status.outdated') }
              : check.isCorrect
                ? { tone: 'success' as const, text: t('matches.banCheck.status.ok') }
                : { tone: 'danger' as const, text: t('matches.banCheck.status.wrong') };
          return (
            <section key={teamId} className={`ban-check-results__card ban-check-results__card--${status.tone}`}>
              <header className="ban-check-results__head">
                <TeamLogo src={logoOf(teamId)} name={teamName(match, teamId)} size={28} />
                <span className="ban-check-results__team">{teamName(match, teamId)}</span>
                <Badge tone={status.tone} dot>
                  {status.text}
                </Badge>
              </header>
              {check && (
                <>
                  <div className="subtle">
                    {t('matches.banCheck.checkedBy', { game: check.gameNumber, by: check.checkedByName ?? '—', at: format.dateTime(check.checkedAt) })}
                    {' · '}
                    {t('matches.banCheck.foundOf', { found: check.foundHeroIds.length, expected: check.expectedHeroIds.length })}
                  </div>
                  {check.missingHeroIds.length > 0 && (
                    <div className="ban-check__diff">
                      <span className="ban-check__diff-label">{t('matches.banCheck.missingLabel')}</span>
                      <HeroChips heroIds={check.missingHeroIds} catalog={catalog} />
                    </div>
                  )}
                  {check.extraHeroIds.length > 0 && (
                    <div className="ban-check__diff">
                      <span className="ban-check__diff-label">{t('matches.banCheck.extraLabel')}</span>
                      <HeroChips heroIds={check.extraHeroIds} catalog={catalog} />
                    </div>
                  )}
                  <CheckScreenshots matchId={match.id} check={check} />
                </>
              )}
              {(canCheck || check) && (
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  {check && (
                    <Button size="sm" variant="secondary" icon="eye" onClick={() => setReviewing(check)}>
                      {t('matches.banCheck.review')}
                    </Button>
                  )}
                  {canCheck && (
                    <Button size="sm" icon="search" onClick={() => setDialogTeam(teamId)}>
                      {check ? t('matches.banCheck.checkAgain') : t('matches.banCheck.check')}
                    </Button>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
      {reviewing && <BanCheckReview match={match} check={reviewing} catalog={catalog} onClose={() => setReviewing(null)} />}
      {canCheck && (
        <BanCheckDialog open={dialogTeam !== null} onClose={() => setDialogTeam(null)} match={match} catalog={catalog} defaultTeamId={dialogTeam} />
      )}
    </div>
  );
}

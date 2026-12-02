import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Badge,
  BadgeList,
  Button,
  Checkbox,
  ConfirmDialog,
  ErrorAlert,
  Input,
  Modal,
  Tabs,
  TextArea,
  useToast,
} from '@/components/ui';
import { useLabels } from '@/i18n/helpers';
import { LANGUAGES } from '@/lib/api/types';
import { heroAssetSrc, heroesApi, useHeroMutation } from './api';
import { ClassBadges, HeroAvatar, PositionBadges, StatusBadge } from './HeroBits';
import { useHeroLabels, useUtcFormat } from './helpers';
import { HERO_ASSET_TYPES, HERO_LANES, type HeroAssetType, type HeroDto, type HeroLane, type HeroPositionInput } from './types';

type TabId = 'overview' | 'names' | 'positions' | 'images' | 'status';

/** Hero detail (read-only for Heroes.View) with Admin editing tabs (Heroes.Manage). Every change is audited. */
export function HeroDetailModal({ hero, canManage, onClose }: { hero: HeroDto | null; canManage: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const labels = useHeroLabels();
  const [tab, setTab] = useState<TabId>('overview');

  const heroId = hero?.id;
  useEffect(() => setTab('overview'), [heroId]);

  const tabs = useMemo(
    () => [
      { id: 'overview', label: t('heroes.detail.tabs.overview') },
      ...(canManage
        ? [
            { id: 'names', label: t('heroes.detail.tabs.names') },
            { id: 'positions', label: t('heroes.detail.tabs.positions') },
            { id: 'images', label: t('heroes.detail.tabs.images') },
            { id: 'status', label: t('heroes.detail.tabs.status') },
          ]
        : []),
    ],
    [t, canManage],
  );

  if (!hero) return null;
  // Forms re-initialize from the latest server data after every save / sync update.
  const formKey = `${hero.id}:${hero.updatedAt}`;
  const splash = heroAssetSrc(hero.splashArt?.url ?? hero.splashArtUrl);

  return (
    <Modal open title={labels.name(hero)} onClose={onClose} size="lg" dismissOnOverlay>
      <div className="stack">
        <div className="hero-banner" style={splash ? { backgroundImage: `url("${splash}")` } : undefined}>
          <div className="hero-banner__overlay">
            <HeroAvatar hero={hero} size={72} />
            <div>
              <div className="hero-banner__name">{labels.name(hero)}</div>
              <div className="hero-banner__code mono">{hero.code}</div>
              <div className="row">
                <StatusBadge hero={hero} />
                <ClassBadges hero={hero} />
              </div>
            </div>
          </div>
        </div>
        <Tabs items={tabs} value={tab} onChange={(id) => setTab(id as TabId)} />
        {tab === 'overview' && <Overview hero={hero} canManage={canManage} />}
        {tab === 'names' && canManage && <NamesForm key={formKey} hero={hero} />}
        {tab === 'positions' && canManage && <PositionsForm key={formKey} hero={hero} />}
        {tab === 'images' && canManage && <ImagesPanel hero={hero} />}
        {tab === 'status' && canManage && <StatusPanel hero={hero} />}
      </div>
    </Modal>
  );
}

function SourceBadge({ source }: { source: string }) {
  const labels = useHeroLabels();
  const { t } = useTranslation();
  return (
    <Badge tone={source === 'Manual' ? 'warning' : 'neutral'} title={source === 'Manual' ? t('heroes.valueSourceManualHint') : t('heroes.valueSourceSyncedHint')}>
      {labels.valueSource(source)}
    </Badge>
  );
}

function Overview({ hero, canManage }: { hero: HeroDto; canManage: boolean }) {
  const { t } = useTranslation();
  const common = useLabels();
  const fmt = useUtcFormat();
  return (
    <div className="stack">
      {!canManage && <Alert tone="info">{t('heroes.readOnlyHint')}</Alert>}
      <dl className="kv">
        <dt>{t('heroes.fields.code')}</dt>
        <dd className="mono">{hero.code}</dd>
        <dt>{t('heroes.fields.defaultName')}</dt>
        <dd>
          <span className="row">
            {hero.defaultName} <SourceBadge source={hero.defaultNameSource} />
          </span>
        </dd>
        {LANGUAGES.map((lang) => {
          const n = hero.localizedNames.find((x) => x.languageCode === lang);
          return [
            <dt key={`${lang}-t`}>{t('heroes.fields.nameIn', { language: common.language(lang) })}</dt>,
            <dd key={`${lang}-d`}>{n ? n.name : <span className="subtle">{t('heroes.fallbackToDefault')}</span>}</dd>,
          ];
        })}
        <dt>{t('heroes.fields.classes')}</dt>
        <dd>{hero.classes.length ? <ClassBadges hero={hero} /> : <span className="subtle">—</span>}</dd>
        <dt>{t('heroes.fields.positions')}</dt>
        <dd>
          <PositionBadges hero={hero} />
        </dd>
        <dt>{t('heroes.fields.status')}</dt>
        <dd>
          <span className="row">
            <StatusBadge hero={hero} />
            {hero.inactiveReason && <span className="muted">{hero.inactiveReason}</span>}
          </span>
        </dd>
        <dt>{t('heroes.fields.images')}</dt>
        <dd>
          <BadgeList>
            {hero.avatar && (
              <Badge tone={hero.avatar.valueSource === 'Manual' ? 'warning' : 'neutral'}>
                {t('heroes.assetTypes.Avatar')}: {t(`heroes.valueSource.${hero.avatar.valueSource}`)}
              </Badge>
            )}
            {hero.splashArt && (
              <Badge tone={hero.splashArt.valueSource === 'Manual' ? 'warning' : 'neutral'}>
                {t('heroes.assetTypes.SplashArt')}: {t(`heroes.valueSource.${hero.splashArt.valueSource}`)}
              </Badge>
            )}
          </BadgeList>
        </dd>
        <dt>{t('heroes.fields.updatedAt')}</dt>
        <dd>{fmt.dateTime(hero.updatedAt)}</dd>
        <dt>{t('heroes.fields.id')}</dt>
        <dd className="mono subtle">{hero.id}</dd>
      </dl>
    </div>
  );
}

// ------------------------------------------------------------------ Names

function NamesForm({ hero }: { hero: HeroDto }) {
  const { t } = useTranslation();
  const common = useLabels();
  const toast = useToast();
  const initialNames = useMemo(
    () => Object.fromEntries(LANGUAGES.map((l) => [l, hero.localizedNames.find((n) => n.languageCode === l)?.name ?? ''])) as Record<string, string>,
    [hero],
  );
  const [defaultName, setDefaultName] = useState(hero.defaultName);
  const [names, setNames] = useState(initialNames);
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [confirmRelease, setConfirmRelease] = useState(false);

  const saveDefault = useHeroMutation(({ name, reason: r }: { name: string | null; reason: string }) => heroesApi.setDefaultName(hero.id, name, r));
  const saveNames = useHeroMutation((changed: Record<string, string | null>) =>
    heroesApi.setNames(hero.id, { names: changed, reason: reason.trim() || null }),
  );

  const defaultMissing = defaultName.trim().length === 0;
  const defaultChanged = defaultName.trim() !== hero.defaultName;
  const changedNames = Object.fromEntries(
    LANGUAGES.filter((l) => names[l].trim() !== initialNames[l]).map((l) => [l, names[l].trim() || null]),
  ) as Record<string, string | null>;
  const dirty = defaultChanged || Object.keys(changedNames).length > 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setError(null);
    setNotice(null);
    if (defaultMissing) return;
    if (!dirty) {
      setNotice(t('heroes.detail.noChanges'));
      return;
    }
    setPending(true);
    try {
      if (defaultChanged) await saveDefault.mutateAsync({ name: defaultName.trim(), reason: reason.trim() });
      if (Object.keys(changedNames).length > 0) await saveNames.mutateAsync(changedNames);
      toast.success(t('heroes.detail.namesSaved'));
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <form className="form" onSubmit={(e) => void submit(e)}>
      <Alert tone="info">{t('heroes.detail.namesHint')}</Alert>
      <div className="form-row">
        <Input
          label={t('heroes.fields.defaultName')}
          value={defaultName}
          maxLength={100}
          onChange={(e) => setDefaultName(e.target.value)}
          error={touched && defaultMissing ? t('heroes.detail.defaultNameRequired') : undefined}
          hint={
            hero.defaultNameSource === 'Manual' ? t('heroes.detail.defaultNameManualHint') : t('heroes.detail.defaultNameSyncedHint')
          }
          required
        />
      </div>
      {hero.defaultNameSource === 'Manual' && (
        <div>
          <Button size="sm" icon="sync" onClick={() => setConfirmRelease(true)} disabled={pending}>
            {t('heroes.detail.releaseDefaultName')}
          </Button>
        </div>
      )}
      <div className="hero-names-grid">
        {LANGUAGES.map((lang) => (
          <Input
            key={lang}
            label={common.language(lang)}
            value={names[lang]}
            maxLength={100}
            placeholder={hero.defaultName}
            onChange={(e) => setNames((prev) => ({ ...prev, [lang]: e.target.value }))}
            optional
          />
        ))}
      </div>
      <TextArea
        label={t('heroes.detail.reason')}
        value={reason}
        maxLength={1000}
        rows={2}
        onChange={(e) => setReason(e.target.value)}
        optional
      />
      {notice && <Alert tone="info">{notice}</Alert>}
      <ErrorAlert error={error} />
      <div className="row">
        <Button type="submit" variant="primary" loading={pending} disabled={!dirty && !pending}>
          {t('common.save')}
        </Button>
        <Button
          disabled={!dirty || pending}
          onClick={() => {
            setDefaultName(hero.defaultName);
            setNames(initialNames);
            setTouched(false);
          }}
        >
          {t('heroes.detail.discard')}
        </Button>
      </div>
      <ConfirmDialog
        open={confirmRelease}
        tone="primary"
        title={t('heroes.detail.releaseDefaultName')}
        message={t('heroes.detail.releaseDefaultNameConfirm', { name: hero.defaultName })}
        onClose={() => setConfirmRelease(false)}
        onConfirm={async (r) => {
          await saveDefault.mutateAsync({ name: null, reason: r });
          toast.success(t('heroes.detail.defaultNameReleased'));
        }}
      />
    </form>
  );
}

// ------------------------------------------------------------------ Positions

function PositionsForm({ hero }: { hero: HeroDto }) {
  const { t } = useTranslation();
  const labels = useHeroLabels();
  const toast = useToast();
  const initial = useMemo(() => {
    const map = new Map<HeroLane, boolean>();
    hero.positions.forEach((p) => map.set(p.position, p.isPrimary));
    return map;
  }, [hero]);
  const [selected, setSelected] = useState<Map<HeroLane, boolean>>(initial);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<unknown>(null);
  const save = useHeroMutation((positions: HeroPositionInput[]) => heroesApi.setPositions(hero.id, positions, reason.trim()));

  const asList = (m: Map<HeroLane, boolean>) =>
    HERO_LANES.filter((l) => m.has(l)).map((l) => ({ position: l, isPrimary: !!m.get(l) }));
  const dirty = JSON.stringify(asList(selected)) !== JSON.stringify(asList(initial));
  const primary = HERO_LANES.find((l) => selected.get(l)) ?? '';

  const toggle = (lane: HeroLane, on: boolean) =>
    setSelected((prev) => {
      const next = new Map(prev);
      if (on) next.set(lane, false);
      else next.delete(lane);
      return next;
    });

  const setPrimary = (lane: HeroLane | '') =>
    setSelected((prev) => {
      const next = new Map<HeroLane, boolean>();
      prev.forEach((_, l) => next.set(l, l === lane));
      return next;
    });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await save.mutateAsync(asList(selected));
      toast.success(t('heroes.detail.positionsSaved'));
    } catch (err) {
      setError(err);
    }
  };

  return (
    <form className="form" onSubmit={(e) => void submit(e)}>
      <Alert tone="info">{t('heroes.detail.positionsHint')}</Alert>
      <table className="table hero-positions">
        <thead>
          <tr>
            <th scope="col">{t('heroes.fields.position')}</th>
            <th scope="col">{t('heroes.detail.plays')}</th>
            <th scope="col">{t('heroes.primaryPosition')}</th>
          </tr>
        </thead>
        <tbody>
          {HERO_LANES.map((lane) => (
            <tr key={lane}>
              <td>{labels.lane(lane)}</td>
              <td>
                <Checkbox
                  label={<span className="sr-only">{labels.lane(lane)}</span>}
                  checked={selected.has(lane)}
                  onChange={(e) => toggle(lane, e.target.checked)}
                />
              </td>
              <td>
                <label className="checkbox">
                  <input
                    type="radio"
                    name={`primary-${hero.id}`}
                    checked={primary === lane}
                    disabled={!selected.has(lane)}
                    onChange={() => setPrimary(lane)}
                  />
                  <span className="sr-only">{t('heroes.primaryPosition')}</span>
                </label>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div>
        <Button size="sm" variant="ghost" disabled={!primary} onClick={() => setPrimary('')}>
          {t('heroes.detail.clearPrimary')}
        </Button>
      </div>
      <TextArea label={t('heroes.detail.reason')} value={reason} maxLength={1000} rows={2} onChange={(e) => setReason(e.target.value)} optional />
      <ErrorAlert error={error} />
      <div className="row">
        <Button type="submit" variant="primary" loading={save.isPending} disabled={!dirty}>
          {t('common.save')}
        </Button>
        <Button disabled={!dirty || save.isPending} onClick={() => setSelected(initial)}>
          {t('heroes.detail.discard')}
        </Button>
      </div>
    </form>
  );
}

// ------------------------------------------------------------------ Images

const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';

function ImagesPanel({ hero }: { hero: HeroDto }) {
  const { t } = useTranslation();
  const labels = useHeroLabels();
  const toast = useToast();
  const [pending, setPending] = useState<{ type: HeroAssetType; file: File; preview: string } | null>(null);
  const [restoring, setRestoring] = useState<HeroAssetType | null>(null);
  const inputs = useRef<Partial<Record<HeroAssetType, HTMLInputElement | null>>>({});
  const upload = useHeroMutation(({ type, file, reason }: { type: HeroAssetType; file: File; reason: string }) =>
    heroesApi.uploadAsset(hero.id, type, file, reason),
  );
  const restore = useHeroMutation(({ type, reason }: { type: HeroAssetType; reason: string }) => heroesApi.restoreSyncedAsset(hero.id, type, reason));

  useEffect(() => () => {
    if (pending) URL.revokeObjectURL(pending.preview);
  }, [pending]);

  return (
    <div className="stack">
      <Alert tone="info">{t('heroes.detail.imagesHint')}</Alert>
      <div className="hero-images">
        {HERO_ASSET_TYPES.map((type) => {
          const asset = type === 'Avatar' ? hero.avatar : hero.splashArt;
          const src = heroAssetSrc(asset?.url ?? (type === 'Avatar' ? hero.avatarUrl : hero.splashArtUrl));
          return (
            <div key={type} className={`hero-image hero-image--${type === 'Avatar' ? 'avatar' : 'splash'}`}>
              <div className="row-between">
                <strong>{labels.assetType(type)}</strong>
                {asset && <SourceBadge source={asset.valueSource} />}
              </div>
              <div className="hero-image__frame">
                {src ? <img src={src} alt={labels.assetType(type)} /> : <span className="subtle">{t('heroes.detail.noImage')}</span>}
              </div>
              <div className="row">
                <input
                  ref={(el) => {
                    inputs.current[type] = el;
                  }}
                  type="file"
                  accept={ACCEPT}
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) setPending({ type, file, preview: URL.createObjectURL(file) });
                  }}
                />
                <Button size="sm" icon="plus" onClick={() => inputs.current[type]?.click()}>
                  {t('heroes.detail.uploadImage')}
                </Button>
                {asset?.valueSource === 'Manual' && (
                  <Button size="sm" icon="sync" onClick={() => setRestoring(type)}>
                    {t('heroes.detail.restoreSynced')}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <ConfirmDialog
        open={!!pending}
        tone="primary"
        title={pending ? t('heroes.detail.uploadTitle', { type: labels.assetType(pending.type) }) : ''}
        message={
          pending ? (
            <span className="stack-sm">
              <span>{t('heroes.detail.uploadConfirm', { file: pending.file.name, size: Math.ceil(pending.file.size / 1024) })}</span>
              <img className="hero-upload-preview" src={pending.preview} alt="" />
            </span>
          ) : undefined
        }
        confirmLabel={t('heroes.detail.uploadImage')}
        onClose={() => setPending(null)}
        onConfirm={async (reason) => {
          if (!pending) return;
          await upload.mutateAsync({ type: pending.type, file: pending.file, reason });
          toast.success(t('heroes.detail.imageUploaded', { type: labels.assetType(pending.type) }));
        }}
      />
      <ConfirmDialog
        open={!!restoring}
        tone="primary"
        title={t('heroes.detail.restoreSynced')}
        message={restoring ? t('heroes.detail.restoreConfirm', { type: labels.assetType(restoring) }) : undefined}
        onClose={() => setRestoring(null)}
        onConfirm={async (reason) => {
          if (!restoring) return;
          await restore.mutateAsync({ type: restoring, reason });
          toast.success(t('heroes.detail.imageRestored', { type: labels.assetType(restoring) }));
        }}
      />
    </div>
  );
}

// ------------------------------------------------------------------ Status

function StatusPanel({ hero }: { hero: HeroDto }) {
  const { t } = useTranslation();
  const labels = useHeroLabels();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const target = hero.status === 'Active' ? 'Inactive' : 'Active';
  const save = useHeroMutation((reason: string) => heroesApi.setStatus(hero.id, target, reason));

  return (
    <div className="stack">
      <Alert tone="info">{t('heroes.detail.statusHint')}</Alert>
      <dl className="kv">
        <dt>{t('heroes.fields.status')}</dt>
        <dd>
          <StatusBadge hero={hero} />
        </dd>
        {hero.inactiveReason && (
          <>
            <dt>{t('heroes.fields.inactiveReason')}</dt>
            <dd>{hero.inactiveReason}</dd>
          </>
        )}
      </dl>
      <div>
        <Button variant={target === 'Inactive' ? 'danger' : 'primary'} icon={target === 'Inactive' ? 'ban' : 'check'} onClick={() => setOpen(true)}>
          {target === 'Inactive' ? t('heroes.detail.deactivate') : t('heroes.detail.activate')}
        </Button>
      </div>
      <ConfirmDialog
        open={open}
        tone={target === 'Inactive' ? 'danger' : 'primary'}
        title={target === 'Inactive' ? t('heroes.detail.deactivate') : t('heroes.detail.activate')}
        message={t(target === 'Inactive' ? 'heroes.detail.deactivateConfirm' : 'heroes.detail.activateConfirm', {
          name: labels.name(hero),
        })}
        onClose={() => setOpen(false)}
        onConfirm={async (reason) => {
          await save.mutateAsync(reason);
          toast.success(t('heroes.detail.statusSaved', { status: labels.status(target) }));
        }}
      />
    </div>
  );
}

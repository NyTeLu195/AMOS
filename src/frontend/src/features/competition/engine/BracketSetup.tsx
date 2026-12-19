import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Checkbox, ConfirmDialog, DateTimePicker, ErrorAlert, Icon, Input, Segmented, Select, useToast } from '@/components/ui';
import { localInputToUtcIso, useMatchLabels, utcIsoToLocalInput } from '@/features/matches';
import { useTournamentLabels } from '@/features/tournaments/labels';
import type { StageDto } from '@/features/tournaments/types';
import { competitionApi, useCompetitionMutation } from '../api';
import { ConnectorCanvas, type Connection } from '../components/Connectors';
import { TeamCell } from '../components/TeamCell';
import { useCompetitionLabels } from '../labels';
import { useMatchTimeFormat } from '../overview/time';
import {
  BRACKET_FORMATS,
  type BracketDto,
  type BracketFormat,
  type BracketLayoutNode,
  type BracketNodeDto,
  type BracketSection,
  type BracketSlotName,
} from '../types';
import { qualifiedTeamsOf, type QualifiedSource } from './qualified';
import type { SeasonTeamIndex } from './shared';

const SECTIONS: BracketSection[] = ['Upper', 'Lower', 'GrandFinal'];
const SLOTS: BracketSlotName[] = ['A', 'B'];
const BEST_OFS = ['default', '1', '3', '5', '7'] as const;
const PREFIX: Record<BracketSection, string> = { Upper: 'UB', Lower: 'LB', GrandFinal: 'GF' };

type Feeder = { from: string; loser: boolean };
type Entry = { code: string; slot: BracketSlotName; seed: number | null };
type Issue = { key: string; params?: Record<string, unknown> };

function fromDto(n: BracketNodeDto): BracketLayoutNode {
  return {
    code: n.code,
    section: n.section,
    round: n.round,
    position: n.position,
    name: n.name ?? null,
    bestOf: n.nodeBestOf ?? null,
    seedA: n.seedA,
    seedB: n.seedB,
    winnerToCode: n.winnerToCode,
    winnerToSlot: n.winnerToCode ? n.winnerToSlot : null,
    loserToCode: n.loserToCode,
    loserToSlot: n.loserToCode ? n.loserToSlot : null,
    scheduledStartTime: n.scheduledStartTime ?? null,
    sidePriorityTeam: n.sidePriorityTeam ?? null,
    sidePriorityGames: n.sidePriorityGames ?? null,
  };
}

const sortNodes = (nodes: readonly BracketLayoutNode[]) =>
  [...nodes].sort((a, b) => SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section) || a.round - b.round || a.position - b.position);

function feedersOf(nodes: readonly BracketLayoutNode[]) {
  const map = new Map<string, Feeder[]>();
  const add = (to: string | null, slot: BracketSlotName | null, f: Feeder) => {
    if (!to || !slot) return;
    const key = `${to}|${slot}`;
    map.set(key, [...(map.get(key) ?? []), f]);
  };
  for (const n of nodes) {
    add(n.winnerToCode, n.winnerToSlot, { from: n.code, loser: false });
    add(n.loserToCode, n.loserToSlot, { from: n.code, loser: true });
  }
  return map;
}

/** Slots no route leads to: they receive a team in step 2 (mirror of BracketLayout.EntrySlots). */
function entrySlotsOf(nodes: readonly BracketLayoutNode[]): Entry[] {
  const fed = feedersOf(nodes);
  return sortNodes(nodes).flatMap((n) =>
    SLOTS.filter((s) => !fed.has(`${n.code}|${s}`)).map((s) => ({ code: n.code, slot: s, seed: s === 'A' ? n.seedA : n.seedB })),
  );
}

/** Client mirror of BracketLayout.Validate (the server checks again on save). */
function layoutIssues(nodes: readonly BracketLayoutNode[]): Issue[] {
  if (nodes.length === 0) return [{ key: 'empty' }];
  const out: Issue[] = [];
  const codes = new Set<string>();
  for (const n of nodes) {
    const code = n.code.trim();
    if (!code || code.length > 32 || codes.has(code)) out.push({ key: 'code', params: { code: n.code || '—' } });
    codes.add(code);
  }
  const positions = new Set<string>();
  for (const n of nodes) {
    const key = `${n.section}|${n.round}|${n.position}`;
    if (positions.has(key)) out.push({ key: 'position', params: { code: n.code } });
    positions.add(key);
  }
  for (const n of nodes) {
    for (const [to, slot] of [
      [n.winnerToCode, n.winnerToSlot],
      [n.loserToCode, n.loserToSlot],
    ] as const) {
      if (to && (!slot || to === n.code || !codes.has(to))) out.push({ key: 'target', params: { code: n.code } });
    }
    if (n.winnerToCode && n.winnerToCode === n.loserToCode && n.winnerToSlot === n.loserToSlot) out.push({ key: 'sameSlot', params: { code: n.code } });
  }
  for (const [key, list] of feedersOf(nodes)) {
    const [code, slot] = key.split('|');
    if (list.length > 1) out.push({ key: 'slotTaken', params: { code, slot, from: list.map((f) => f.from).join(', ') } });
  }
  // Loops: a team could come back to a match it already played.
  const next = new Map(nodes.map((n) => [n.code, [n.winnerToCode, n.loserToCode].filter((c): c is string => !!c && codes.has(c))]));
  const state = new Map<string, number>();
  const visit = (c: string): boolean => {
    if (state.has(c)) return state.get(c) === 1;
    state.set(c, 1);
    for (const to of next.get(c) ?? []) if (visit(to)) return true;
    state.set(c, 2);
    return false;
  };
  if ([...next.keys()].some(visit)) out.push({ key: 'cycle' });
  const finals = nodes.filter((n) => !n.winnerToCode).length;
  if (finals !== 1) out.push({ key: 'finalCount', params: { count: finals } });
  if (entrySlotsOf(nodes).length < 2) out.push({ key: 'entries' });
  return out;
}

function nextCode(nodes: readonly BracketLayoutNode[], section: BracketSection, round: number) {
  const used = new Set(nodes.map((n) => n.code));
  if (section === 'GrandFinal') {
    if (!used.has('GF')) return 'GF';
    for (let k = 2; ; k++) if (!used.has(`GF${k}`)) return `GF${k}`;
  }
  for (let k = 1; ; k++) {
    const code = `${PREFIX[section]}-R${round}-M${k}`;
    if (!used.has(code)) return code;
  }
}

const layoutFormat = (nodes: readonly BracketLayoutNode[]): BracketFormat =>
  nodes.some((n) => n.loserToCode) ? 'DoubleElimination' : 'SingleElimination';

/** Read-only drawing of a layout: one column per round, winner lines (green) and loser drops (red, dashed). */
function LayoutBoard({
  nodes,
  selected,
  onSelect,
  slotContent,
}: {
  nodes: readonly BracketLayoutNode[];
  selected?: string | null;
  onSelect?: (code: string) => void;
  slotContent: (node: BracketLayoutNode, slot: BracketSlotName) => ReactNode;
}) {
  const { t } = useTranslation();
  const labels = useCompetitionLabels();
  const matchLabels = useMatchLabels();
  const time = useMatchTimeFormat();
  // Loser drops cross the whole bracket: drawn for the hovered / selected match only (the slots name their source).
  const [hover, setHover] = useState<string | null>(null);
  const connections = useMemo<Connection[]>(() => {
    const focus = new Set([hover, selected].filter((x): x is string => !!x));
    return [
      ...nodes.filter((n) => n.winnerToCode).map((n) => ({ from: n.code, to: n.winnerToCode!, tone: 'win' as const })),
      ...nodes
        .filter((n) => n.loserToCode && (focus.has(n.code) || focus.has(n.loserToCode)))
        .map((n) => ({ from: n.code, to: n.loserToCode!, tone: 'loss' as const, dashed: true, gutter: true, over: true })),
    ];
  }, [nodes, hover, selected]);
  const sections = SECTIONS.map((section) => {
    const list = nodes.filter((n) => n.section === section);
    const rounds = [...new Set(list.map((n) => n.round))].sort((a, b) => a - b);
    return { section, rounds: rounds.map((r) => ({ round: r, nodes: list.filter((n) => n.round === r).sort((a, b) => a.position - b.position) })) };
  }).filter((s) => s.rounds.length > 0);

  const renderSection = ({ section, rounds }: (typeof sections)[number]) => (
    <div key={section} className="stack-sm">
      <h3 className="comp-subtitle">{labels.bracketSection(section)}</h3>
      <div className="comp-bracket">
        {rounds.map(({ round, nodes: column }) => (
          <div key={round} className="comp-bracket__round">
            <div className="comp-round__title">{t('competition.engine.round', { round })}</div>
            <div className="comp-bracket__nodes">
              {column.map((n) => {
                const content = (
                  <>
                    <div className="comp-node__head">
                      <span className="mono comp-node__code">{n.code}</span>
                      <Badge tone={n.bestOf ? 'primary' : 'neutral'}>{n.bestOf ? matchLabels.bestOf(n.bestOf) : t('competition.engine.bracket.layout.bestOfDefault')}</Badge>
                    </div>
                    {n.name && <div className="comp-node__name">{n.name}</div>}
                    {SLOTS.map((s) => (
                      <div key={s} className="comp-node__slot">
                        <span className="comp-node__seed">{s}</span>
                        <span>{slotContent(n, s)}</span>
                        <span />
                      </div>
                    ))}
                    {n.scheduledStartTime && (
                      <div className="comp-node__schedule subtle" title={time.full(n.scheduledStartTime)}>
                        {time.short(n.scheduledStartTime)}
                      </div>
                    )}
                  </>
                );
                const cls = `comp-node comp-layout-node${selected === n.code ? ' comp-layout-node--selected' : ''}`;
                const hoverProps = {
                  onMouseEnter: () => setHover(n.code),
                  onMouseLeave: () => setHover((h) => (h === n.code ? null : h)),
                };
                return onSelect ? (
                  <button key={n.code} type="button" className={cls} data-conn={n.code} onClick={() => onSelect(n.code)} {...hoverProps}>
                    {content}
                  </button>
                ) : (
                  <div key={n.code} className={cls} data-conn={n.code} {...hoverProps}>
                    {content}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  const main = sections.filter((x) => x.section !== 'GrandFinal');
  const final = sections.find((x) => x.section === 'GrandFinal');
  return (
    <div className="comp-bracket-scroll">
      <ConnectorCanvas connections={connections} className="comp-bracket-canvas">
        <div className="comp-bracket-layout">
          <div className="comp-bracket-main">{main.map(renderSection)}</div>
          {final && <div className="comp-bracket-final">{renderSection(final)}</div>}
        </div>
      </ConnectorCanvas>
      <div className="comp-layout-legend subtle">
        <span>
          <span className="comp-layout-legend__line comp-layout-legend__line--win" /> {t('competition.engine.bracket.layout.legendWinner')}
        </span>
        <span>
          <span className="comp-layout-legend__line comp-layout-legend__line--loss" /> {t('competition.engine.bracket.layout.legendLoser')}
        </span>
      </div>
    </div>
  );
}

/** "Thắng UB-R1-M1" / "Thua …" for a fed slot, the seed placeholder for an entry slot. */
function useSlotSource(nodes: readonly BracketLayoutNode[]) {
  const { t } = useTranslation();
  const fed = useMemo(() => feedersOf(nodes), [nodes]);
  return (n: BracketLayoutNode, s: BracketSlotName) => {
    const f = fed.get(`${n.code}|${s}`)?.[0];
    if (f) return t(f.loser ? 'competition.engine.bracket.layout.fromLoser' : 'competition.engine.bracket.layout.fromWinner', { code: f.from });
    const seed = s === 'A' ? n.seedA : n.seedB;
    return seed ? t('competition.engine.bracket.layout.seed', { seed }) : t('competition.engine.bracket.layout.waitingPair');
  };
}

/**
 * Hand-drawn elimination bracket (ADR-058). Step 1, any time: the matches, where each winner / loser goes and the Best
 * Of of each match (from a template or match by match). Step 2, once the previous stage is over: the teams of the
 * entry slots (first-round pairs); later matches get their teams automatically as results come in.
 */
export function BracketSetup({
  stageId,
  stageType,
  teams,
  stages,
  bracket,
  onCancel,
  onSaved,
}: {
  stageId: string;
  stageType: string;
  teams: SeasonTeamIndex;
  stages: StageDto[];
  /** Saved layout (awaiting entries, or no match yet when re-editing); null = nothing saved yet. */
  bracket: BracketDto | null;
  /** Shown when editing the layout of a bracket that already has its teams: back to the bracket view. */
  onCancel?: () => void;
  /** Started bracket: called after the layout is saved (back to the bracket view). */
  onSaved?: () => void;
}) {
  const { t } = useTranslation();
  const saved = useMemo(() => sortNodes((bracket?.nodes ?? []).map(fromDto)), [bracket]);
  const [draft, setDraft] = useState<BracketLayoutNode[]>(saved);
  const [step, setStep] = useState<1 | 2>(bracket?.awaitingEntries ? 2 : 1);
  useEffect(() => setDraft(saved), [saved]);
  const dirty = JSON.stringify(sortNodes(draft)) !== JSON.stringify(saved);
  const issues = useMemo(() => layoutIssues(draft), [draft]);
  // Started bracket (a bracket match exists): pairs are done, nodes with a match keep their code.
  const lockedCodes = useMemo(() => new Set((bracket?.nodes ?? []).filter((n) => n.matchId).map((n) => n.code)), [bracket]);
  const started = lockedCodes.size > 0 && !bracket?.awaitingEntries;
  const canPair = saved.length > 0 && !dirty && !started;

  return (
    <div className="stack">
      <div className="comp-steps">
        <button type="button" className={`comp-step${step === 1 ? ' comp-step--active' : ''}`} onClick={() => setStep(1)}>
          <span className={`comp-step__num${saved.length > 0 && !dirty ? ' comp-step__num--done' : ''}`}>
            {saved.length > 0 && !dirty ? <Icon name="check" size={14} /> : 1}
          </span>
          <span>
            <strong>{t('competition.engine.bracket.layout.step1')}</strong>
            <span className="subtle">
              {saved.length > 0 && !dirty
                ? t('competition.engine.bracket.layout.step1Saved', { count: saved.length })
                : dirty && draft.length > 0
                  ? t('competition.engine.bracket.layout.step1Unsaved')
                  : t('competition.engine.bracket.layout.step1Hint')}
            </span>
          </span>
        </button>
        <button type="button" className={`comp-step${step === 2 ? ' comp-step--active' : ''}`} disabled={started} onClick={() => setStep(2)}>
          <span className={`comp-step__num${started ? ' comp-step__num--done' : ''}`}>{started ? <Icon name="check" size={14} /> : 2}</span>
          <span>
            <strong>{t('competition.engine.bracket.layout.step2')}</strong>
            <span className="subtle">
              {started
                ? t('competition.engine.bracket.layout.step2Started')
                : canPair
                  ? t('competition.engine.bracket.layout.step2Hint')
                  : t('competition.engine.bracket.layout.step2NeedLayout')}
            </span>
          </span>
        </button>
      </div>
      {onCancel && (
        <div>
          <Button variant="ghost" icon="chevronLeft" onClick={onCancel}>
            {t('competition.engine.bracket.layout.backToBracket')}
          </Button>
        </div>
      )}
      {started && <Alert tone="info">{t('competition.engine.bracket.layout.startedHint')}</Alert>}
      {step === 1 || started ? (
        <LayoutEditor
          stageId={stageId}
          stageType={stageType}
          draft={draft}
          setDraft={setDraft}
          issues={issues}
          dirty={dirty}
          lockedCodes={lockedCodes}
          started={started}
          onSaved={onSaved}
        />
      ) : canPair ? (
        <EntriesPanel stageId={stageId} nodes={saved} teams={teams} stages={stages} onDone={onCancel} />
      ) : (
        <Alert tone="info">{t('competition.engine.bracket.layout.unsavedWarning')}</Alert>
      )}
    </div>
  );
}

function LayoutEditor({
  stageId,
  stageType,
  draft,
  setDraft,
  issues,
  dirty,
  lockedCodes,
  started,
  onSaved,
}: {
  stageId: string;
  stageType: string;
  draft: BracketLayoutNode[];
  setDraft: (next: BracketLayoutNode[] | ((prev: BracketLayoutNode[]) => BracketLayoutNode[])) => void;
  issues: Issue[];
  dirty: boolean;
  /** Codes of the nodes that have a bracket match: they cannot be removed or renamed. */
  lockedCodes: ReadonlySet<string>;
  /** The bracket has matches: no template (it would replace every match). */
  started: boolean;
  onSaved?: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const labels = useCompetitionLabels();
  const matchLabels = useMatchLabels();
  const slotSource = useSlotSource(draft);
  const [selected, setSelected] = useState<string | null>(null);
  const [format, setFormat] = useState<BracketFormat>(stageType === 'SingleElimination' ? 'SingleElimination' : 'DoubleElimination');
  const [teamCount, setTeamCount] = useState('4');
  const [addSection, setAddSection] = useState<BracketSection>('Upper');
  const [addRound, setAddRound] = useState('1');
  const [error, setError] = useState<unknown>(null);
  const template = useCompetitionMutation(({ f, n }: { f: BracketFormat; n: number }) => competitionApi.bracketTemplate(stageId, f, n));
  const save = useCompetitionMutation(
    (nodes: BracketLayoutNode[]) => competitionApi.saveBracketLayout(stageId, { format: layoutFormat(nodes), nodes, reason: null }),
    [['matches']],
  );

  const node = draft.find((n) => n.code === selected) ?? null;
  const fed = useMemo(() => feedersOf(draft), [draft]);
  const entries = useMemo(() => entrySlotsOf(draft), [draft]);
  const count = Number(teamCount);
  const countOk = Number.isInteger(count) && count >= (format === 'DoubleElimination' ? 3 : 2) && count <= 64;

  const update = (code: string, patch: Partial<BracketLayoutNode>) => setDraft((prev) => prev.map((n) => (n.code === code ? { ...n, ...patch } : n)));

  const useTemplate = async () => {
    setError(null);
    try {
      const r = await template.mutateAsync({ f: format, n: count });
      setDraft(sortNodes(r.nodes.map(fromDto)));
      setSelected(null);
    } catch (e) {
      setError(e);
    }
  };

  const addMatch = () => {
    const round = Math.max(1, Math.min(64, Number(addRound) || 1));
    const code = nextCode(draft, addSection, round);
    const position = Math.max(-1, ...draft.filter((n) => n.section === addSection && n.round === round).map((n) => n.position)) + 1;
    setDraft((prev) => [
      ...prev,
      { code, section: addSection, round, position, name: null, bestOf: null, seedA: null, seedB: null, winnerToCode: null, winnerToSlot: null, loserToCode: null, loserToSlot: null, scheduledStartTime: null },
    ]);
    setSelected(code);
  };

  const remove = (code: string) => {
    setDraft((prev) =>
      prev
        .filter((n) => n.code !== code)
        .map((n) => ({
          ...n,
          ...(n.winnerToCode === code ? { winnerToCode: null, winnerToSlot: null } : {}),
          ...(n.loserToCode === code ? { loserToCode: null, loserToSlot: null } : {}),
        })),
    );
    setSelected(null);
  };

  const rename = (code: string, next: string) => {
    const value = next.trim();
    if (!value || value === code || value.length > 32 || draft.some((n) => n.code === value)) return;
    setDraft((prev) =>
      prev.map((n) => ({
        ...n,
        code: n.code === code ? value : n.code,
        winnerToCode: n.winnerToCode === code ? value : n.winnerToCode,
        loserToCode: n.loserToCode === code ? value : n.loserToCode,
      })),
    );
    setSelected(value);
  };

  /** Moves the match within its column (swaps positions with the neighbour). */
  const move = (code: string, delta: number) => {
    const n = draft.find((x) => x.code === code);
    if (!n) return;
    const column = draft.filter((x) => x.section === n.section && x.round === n.round).sort((a, b) => a.position - b.position);
    const i = column.findIndex((x) => x.code === code);
    const other = column[i + delta];
    if (!other) return;
    setDraft((prev) => prev.map((x) => (x.code === code ? { ...x, position: other.position } : x.code === other.code ? { ...x, position: n.position } : x)));
  };

  /** Section / round change: the match goes to the end of its new column. */
  const place = (code: string, section: BracketSection, round: number) => {
    const position = Math.max(-1, ...draft.filter((x) => x.code !== code && x.section === section && x.round === round).map((x) => x.position)) + 1;
    update(code, { section, round, position });
  };

  const submit = async () => {
    setError(null);
    try {
      await save.mutateAsync(sortNodes(draft));
      toast.success(t('competition.engine.bracket.layout.saved'));
      onSaved?.();
    } catch (e) {
      setError(e);
    }
  };

  const targetOptions = (self: string, none: string) => [
    { value: '', label: none },
    ...sortNodes(draft)
      .filter((n) => n.code !== self)
      .map((n) => ({ value: n.code, label: n.name ? `${n.code} · ${n.name}` : n.code })),
  ];
  const slotOptions = SLOTS.map((s) => ({ value: s, label: t('competition.engine.bracket.layout.slotOption', { slot: s }) }));
  const issueText = (i: Issue) => t(`competition.engine.bracket.layout.issues.${i.key}`, i.params);

  return (
    <div className="stack">
      <div className="toolbar">
        <Select
          label={t('competition.engine.bracket.layout.template')}
          value={format}
          onChange={(e) => setFormat(e.target.value as BracketFormat)}
          options={BRACKET_FORMATS.map((f) => ({ value: f, label: labels.bracketFormat(f) }))}
        />
        <Input
          label={t('competition.engine.bracket.layout.teamCount')}
          type="number"
          min={2}
          max={64}
          value={teamCount}
          onChange={(e) => setTeamCount(e.target.value)}
          style={{ width: 90 }}
        />
        <div className="comp-toolbar-actions">
          <Button icon="refresh" loading={template.isPending} disabled={!countOk || started} onClick={() => void useTemplate()}>
            {t('competition.engine.bracket.layout.useTemplate')}
          </Button>
        </div>
        <span className="comp-toolbar-sep" />
        <Select
          label={t('competition.engine.bracket.layout.section')}
          value={addSection}
          onChange={(e) => setAddSection(e.target.value as BracketSection)}
          options={SECTIONS.map((s) => ({ value: s, label: labels.bracketSection(s) }))}
        />
        <Input
          label={t('competition.engine.bracket.layout.round')}
          type="number"
          min={1}
          max={64}
          value={addRound}
          onChange={(e) => setAddRound(e.target.value)}
          style={{ width: 70 }}
        />
        <div className="comp-toolbar-actions">
          <Button icon="plus" onClick={addMatch}>
            {t('competition.engine.bracket.layout.addMatch')}
          </Button>
        </div>
      </div>

      {draft.length === 0 ? (
        <Alert tone="info">{t('competition.engine.bracket.layout.empty')}</Alert>
      ) : (
        <>
          <p className="subtle">{t('competition.engine.bracket.layout.selectHint')}</p>
          <LayoutBoard nodes={draft} selected={selected} onSelect={setSelected} slotContent={(n, s) => <span className="subtle">{slotSource(n, s)}</span>} />
        </>
      )}

      <div className="comp-layout-panels">
        <div className="card comp-layout-editor">
          {node ? (
            <>
              <div className="card__header">
                <div className="comp-layout-editor__title">
                  <span className="mono">{node.code}</span>
                  {node.name && <span className="subtle">{node.name}</span>}
                </div>
                <div className="row comp-layout-editor__actions">
                  <Button size="sm" variant="ghost" iconOnly icon="chevronDown" className="comp-up" label={t('competition.manualRank.moveUp')} onClick={() => move(node.code, -1)} />
                  <Button size="sm" variant="ghost" iconOnly icon="chevronDown" label={t('competition.manualRank.moveDown')} onClick={() => move(node.code, 1)} />
                  <Button size="sm" variant="ghost" icon="trash" disabled={lockedCodes.has(node.code)} onClick={() => remove(node.code)}>
                    {t('competition.engine.bracket.layout.remove')}
                  </Button>
                </div>
              </div>
              <div className="card__body form">
                <div className="form-row">
                  <Input
                    key={node.code}
                    label={t('competition.engine.bracket.layout.code')}
                    defaultValue={node.code}
                    maxLength={32}
                    disabled={lockedCodes.has(node.code)}
                    hint={lockedCodes.has(node.code) ? t('competition.engine.bracket.layout.lockedMatch') : undefined}
                    onBlur={(e) => rename(node.code, e.target.value)}
                  />
                  <Input
                    label={t('competition.engine.bracket.layout.name')}
                    placeholder={t('competition.engine.bracket.layout.namePlaceholder')}
                    value={node.name ?? ''}
                    maxLength={64}
                    onChange={(e) => update(node.code, { name: e.target.value || null })}
                  />
                </div>
                <div className="form-row">
                  <Select
                    label={t('competition.engine.bracket.layout.section')}
                    value={node.section}
                    onChange={(e) => place(node.code, e.target.value as BracketSection, node.round)}
                    options={SECTIONS.map((s) => ({ value: s, label: labels.bracketSection(s) }))}
                  />
                  <Input
                    label={t('competition.engine.bracket.layout.round')}
                    type="number"
                    min={1}
                    max={64}
                    value={String(node.round)}
                    onChange={(e) => {
                      const r = Number(e.target.value);
                      if (Number.isInteger(r) && r >= 1 && r <= 64) place(node.code, node.section, r);
                    }}
                  />
                </div>
                <div className="field">
                  <span className="field__label">{t('competition.engine.bracket.layout.bestOf')}</span>
                  <Segmented
                    aria-label={t('competition.engine.bracket.layout.bestOf')}
                    value={node.bestOf ? String(node.bestOf) : 'default'}
                    onChange={(v) => update(node.code, { bestOf: v === 'default' ? null : Number(v) })}
                    options={BEST_OFS.map((b) => ({ value: b, label: b === 'default' ? t('competition.engine.bracket.layout.bestOfDefault') : matchLabels.bestOf(Number(b)) }))}
                  />
                </div>
                <DateTimePicker
                  label={t('competition.engine.bracket.schedule.time')}
                  optional
                  value={utcIsoToLocalInput(node.scheduledStartTime)}
                  onChange={(v) => update(node.code, { scheduledStartTime: localInputToUtcIso(v) })}
                  hint={t('competition.engine.bracket.schedule.hint')}
                />

                <div className="comp-layout-editor__section">{t('competition.engine.bracket.layout.routes')}</div>
                <div className="comp-route-row">
                  <Select
                    label={t('competition.engine.bracket.layout.winnerTo')}
                    value={node.winnerToCode ?? ''}
                    onChange={(e) => update(node.code, { winnerToCode: e.target.value || null, winnerToSlot: e.target.value ? (node.winnerToSlot ?? 'A') : null })}
                    options={targetOptions(node.code, t('competition.engine.bracket.layout.champion'))}
                  />
                  {node.winnerToCode ? (
                    <Select
                      label={t('competition.engine.bracket.layout.slot')}
                      value={node.winnerToSlot ?? 'A'}
                      onChange={(e) => update(node.code, { winnerToSlot: e.target.value as BracketSlotName })}
                      options={slotOptions}
                    />
                  ) : (
                    <span />
                  )}
                </div>
                <div className="comp-route-row">
                  <Select
                    label={t('competition.engine.bracket.layout.loserTo')}
                    value={node.loserToCode ?? ''}
                    onChange={(e) => update(node.code, { loserToCode: e.target.value || null, loserToSlot: e.target.value ? (node.loserToSlot ?? 'A') : null })}
                    options={targetOptions(node.code, t('competition.engine.bracket.layout.eliminated'))}
                  />
                  {node.loserToCode ? (
                    <Select
                      label={t('competition.engine.bracket.layout.slot')}
                      value={node.loserToSlot ?? 'A'}
                      onChange={(e) => update(node.code, { loserToSlot: e.target.value as BracketSlotName })}
                      options={slotOptions}
                    />
                  ) : (
                    <span />
                  )}
                </div>
                {SLOTS.some((s) => !fed.has(`${node.code}|${s}`)) && (
                  <div className="form-row">
                    {SLOTS.filter((s) => !fed.has(`${node.code}|${s}`)).map((s) => (
                      <Input
                        key={s}
                        label={t('competition.engine.bracket.layout.entrySeed', { slot: s })}
                        type="number"
                        min={1}
                        max={512}
                        value={String((s === 'A' ? node.seedA : node.seedB) ?? '')}
                        onChange={(e) => {
                          const v = e.target.value ? Number(e.target.value) : null;
                          update(node.code, s === 'A' ? { seedA: v } : { seedB: v });
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="card__body comp-layout-editor__empty">
              <Icon name="bracket" size={22} />
              <span className="subtle">{t('competition.engine.bracket.layout.selectHint')}</span>
            </div>
          )}
        </div>
        <div className="card comp-layout-checks">
          <div className="card__header">
            <span className="card__title">{t('competition.engine.bracket.layout.checks')}</span>
            {draft.length > 0 && <span className="subtle">{t('competition.engine.bracket.layout.entrySlots', { count: entries.length })}</span>}
          </div>
          <div className="card__body stack-sm">
            {issues.length === 0 ? (
              <Alert tone="success">{t('competition.engine.bracket.layout.checksOk')}</Alert>
            ) : (
              <ul className="comp-layout-issues">
                {issues.map((i, k) => (
                  <li key={k}>
                    <Icon name="alert" size={14} /> {issueText(i)}
                  </li>
                ))}
              </ul>
            )}
            <ErrorAlert error={error} />
          </div>
          <div className="comp-layout-checks__foot">
            {!dirty && draft.length > 0 && <span className="subtle">{t('competition.engine.bracket.layout.noChanges')}</span>}
            <Button variant="primary" icon="check" loading={save.isPending} disabled={issues.length > 0 || !dirty} onClick={() => void submit()}>
              {t('competition.engine.bracket.layout.save')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function EntriesPanel({
  stageId,
  nodes,
  teams,
  stages,
  onDone,
}: {
  stageId: string;
  nodes: BracketLayoutNode[];
  teams: SeasonTeamIndex;
  stages: StageDto[];
  onDone?: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const stageLabels = useTournamentLabels();
  const slotSource = useSlotSource(nodes);
  const entries = useMemo(() => entrySlotsOf(nodes), [nodes]);
  const current = stages.find((s) => s.id === stageId);
  const earlier = current ? stages.filter((s) => s.order < current.order) : [];
  const [sourceId, setSourceId] = useState('');
  const source = earlier.find((s) => s.id === sourceId) ?? earlier[earlier.length - 1];
  const [qualified, setQualified] = useState<{ teamIds: string[]; source: QualifiedSource; stage: string } | null>(null);
  const [taking, setTaking] = useState(false);
  const [takeError, setTakeError] = useState<unknown>(null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [createMatches, setCreateMatches] = useState(true);
  const [touched, setTouched] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const apply = useCompetitionMutation(
    (body: { entries: { code: string; slot: BracketSlotName; teamId: string | null }[]; createMatches: boolean }) =>
      competitionApi.setBracketEntries(stageId, { ...body, reason: null }),
    [['matches']],
  );

  const keyOf = (e: Entry) => `${e.code}|${e.slot}`;
  const chosen = entries.map((e) => picked[keyOf(e)]).filter(Boolean);
  const duplicates = new Set(chosen.filter((id, i) => chosen.indexOf(id) !== i));
  const enough = chosen.length >= 2;

  const take = async () => {
    if (!source) return;
    setTaking(true);
    setTakeError(null);
    try {
      const q = await qualifiedTeamsOf(source);
      setQualified({ ...q, stage: source.name });
    } catch (e) {
      setTakeError(e);
    } finally {
      setTaking(false);
    }
  };

  /** Seeded slots take the qualified team of that rank; slots without a seed take the remaining teams in order. */
  const fillBySeed = () => {
    if (!qualified) return;
    const next: Record<string, string> = {};
    const used = new Set<string>();
    for (const e of entries) {
      const id = e.seed ? qualified.teamIds[e.seed - 1] : undefined;
      if (id && !used.has(id)) {
        next[keyOf(e)] = id;
        used.add(id);
      }
    }
    const rest = qualified.teamIds.filter((id) => !used.has(id));
    for (const e of entries) if (!e.seed && rest.length > 0) next[keyOf(e)] = rest.shift()!;
    setPicked(next);
  };

  const order = qualified ? new Map(qualified.teamIds.map((id, i) => [id, i])) : new Map<string, number>();
  const teamOptions = [
    { value: '', label: t('competition.engine.bracket.layout.emptySlot') },
    ...[...teams.teams]
      .sort((a, b) => (order.get(a.teamId) ?? 1e6) - (order.get(b.teamId) ?? 1e6))
      .map((x) => ({ value: x.teamId, label: `${order.has(x.teamId) ? `${order.get(x.teamId)! + 1}. ` : ''}${x.shortName} · ${x.fullName}` })),
  ];
  const nameOf = new Map(nodes.map((n) => [n.code, n.name]));

  return (
    <div className="stack">
      <p className="muted">{t('competition.engine.bracket.layout.entriesIntro')}</p>
      {earlier.length > 0 && source && (
        <div className="toolbar">
          <Select
            label={t('competition.engine.bracket.fromStage')}
            value={source.id}
            onChange={(e) => setSourceId(e.target.value)}
            options={earlier.map((s) => ({ value: s.id, label: `${s.name} · ${stageLabels.stageType(s.type)}` }))}
          />
          <div className="comp-toolbar-actions">
            <Button icon="download" loading={taking} onClick={() => void take()}>
              {t('competition.engine.bracket.takeQualified')}
            </Button>
            <Button icon="check" disabled={!qualified || qualified.teamIds.length === 0} onClick={fillBySeed}>
              {t('competition.engine.bracket.layout.seedFill')}
            </Button>
          </div>
        </div>
      )}
      <ErrorAlert error={takeError} />
      {qualified &&
        (qualified.teamIds.length === 0 ? (
          <Alert tone="warning">{t('competition.engine.bracket.noneQualified', { stage: qualified.stage })}</Alert>
        ) : (
          <div className="comp-layout-qualified">
            <span className="subtle">{t('competition.engine.bracket.layout.qualified', { stage: qualified.stage })}</span>
            {qualified.teamIds.map((id, i) => (
              <span key={id} className="comp-layout-qualified__team">
                {i + 1}. <TeamCell team={teams.ref(id)} size={16} />
              </span>
            ))}
          </div>
        ))}
      <div className="comp-layout-entries">
        {entries.map((e) => {
          const k = keyOf(e);
          const name = nameOf.get(e.code);
          return (
            <div key={k} className="comp-layout-entry">
              <div className="comp-layout-entry__slot">
                <span className="mono">
                  {e.code} · {e.slot}
                </span>
                <span className="subtle">
                  {name ? `${name} · ` : ''}
                  {e.seed ? t('competition.engine.bracket.layout.seed', { seed: e.seed }) : t('competition.engine.bracket.layout.waitingPair')}
                </span>
              </div>
              <Select
                aria-label={`${e.code} ${e.slot}`}
                value={picked[k] ?? ''}
                onChange={(ev) => setPicked((p) => ({ ...p, [k]: ev.target.value }))}
                options={teamOptions}
                error={picked[k] && duplicates.has(picked[k]) ? t('competition.engine.bracket.layout.duplicateTeam') : undefined}
              />
            </div>
          );
        })}
      </div>
      <LayoutBoard
        nodes={nodes}
        slotContent={(n, s) => {
          const id = picked[`${n.code}|${s}`];
          return id ? <TeamCell team={teams.ref(id)} size={16} /> : <span className="subtle">{slotSource(n, s)}</span>;
        }}
      />
      {touched && !enough && <Alert tone="warning">{t('competition.engine.bracket.layout.notEnough')}</Alert>}
      <div className="row">
        <Checkbox label={t('competition.engine.bracket.createMatches')} checked={createMatches} onChange={(e) => setCreateMatches(e.target.checked)} />
        <Button
          variant="primary"
          icon="check"
          onClick={() => {
            setTouched(true);
            if (enough && duplicates.size === 0) setConfirming(true);
          }}
        >
          {t('competition.engine.bracket.layout.confirm')}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        tone="primary"
        requireReason={false}
        title={t('competition.engine.bracket.layout.confirmTitle')}
        message={t('competition.engine.bracket.layout.confirmMessage', { count: chosen.length })}
        onConfirm={async () => {
          await apply.mutateAsync({ entries: entries.map((e) => ({ code: e.code, slot: e.slot, teamId: picked[keyOf(e)] || null })), createMatches });
          toast.success(t('competition.engine.bracket.layout.confirmed'));
          onDone?.();
        }}
        onClose={() => setConfirming(false)}
      />
    </div>
  );
}

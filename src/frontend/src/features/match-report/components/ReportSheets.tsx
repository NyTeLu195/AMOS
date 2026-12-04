import type { ReactNode } from 'react';
import i18n from 'i18next';
import { useCampSignatureUrl } from '@/features/matches';
import { apiBase } from '@/lib/api/config';
import { DEFAULT_REPLACEMENT_NOTE } from '../defaults';
import type { MatchReportDto, ReportGameDto, ReportTeamDto } from '../types';

/** Reports are official documents printed in English, whatever the interface language (templates of the organiser). */
const en = () => i18n.getFixedT('en');

/** Default draft shape when no game was drafted yet (MatchSettings.StandardSequence). */
const DEFAULT_BANS = 4;
const PICKS = 5;

/** DB timestamps are UTC but may be serialized without a zone designator. */
function asDate(iso: string | null): Date | null {
  if (!iso) return null;
  return new Date(/([zZ]|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`);
}

const pad = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "14:05, 04/12/2026" (local time of the venue machine). */
function dateTime(iso: string | null): string {
  const d = asDate(iso);
  return d ? `${pad(d.getHours())}:${pad(d.getMinutes())}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : '';
}

/** "04 December 2026". */
function longDate(iso: string | null): string {
  const d = asDate(iso);
  return d ? `${pad(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` : '';
}

export const teamLabel = (team: ReportTeamDto) => (team.fullName && team.fullName !== team.shortName ? `${team.fullName} (${team.shortName})` : team.shortName);

const opponent = (r: MatchReportDto, teamId: string) => (teamId === r.teamA.id ? r.teamB : r.teamA);

const startOf = (r: MatchReportDto) => r.actualStartTime ?? r.scheduledStartTime;

/** Header image of the tournament (report logo, else tournament logo). */
function ReportLogo({ r }: { r: MatchReportDto }) {
  return <div className="mr-logo">{r.header.logoPath && <img src={`${apiBase}${r.header.logoPath}`} alt="" />}</div>;
}

/** Ban rows: the most bans a team had in one game (draft rules can differ), the default shape before any draft. */
function banRows(r: MatchReportDto): number {
  const counts = r.games.flatMap((g) => [r.teamA.id, r.teamB.id].map((id) => g.draft.filter((d) => d.teamId === id && d.action === 'Ban').length));
  const max = Math.max(0, ...counts);
  return max > 0 ? max : DEFAULT_BANS;
}

function heroCell(g: ReportGameDto | undefined, teamId: string, action: 'Ban' | 'Pick', index: number): string {
  const slot = g?.draft.filter((d) => d.teamId === teamId && d.action === action)[index];
  if (!slot) return '';
  if (slot.forfeited) return '(forfeited)';
  return slot.heroName ?? '';
}

function resultCell(g: ReportGameDto | undefined, teamId: string): string {
  if (!g) return '';
  if (g.status === 'NotPlayed' && !g.winnerTeamId) return 'Not played';
  const penalty = g.resultSource && g.resultSource !== 'Played' ? ' (penalty)' : '';
  if (g.winnerTeamId === teamId) return `Winner${penalty}`;
  if (g.loserTeamId === teamId) return `Loser${penalty}`;
  return '';
}

function sideCell(g: ReportGameDto | undefined, teamId: string): string {
  if (!g || g.status === 'NotPlayed') return '';
  if (g.blueTeamId === teamId) return 'Blue';
  if (g.redTeamId === teamId) return 'Red';
  return '';
}

const gameTag = (n: number | null) => (n ? `Game ${n}: ` : '');

function minutes(seconds: number | null): string {
  if (seconds == null) return '';
  const m = Math.max(1, Math.round(seconds / 60));
  return ` (${m} min)`;
}

/** Technical problems of the team (and those concerning both teams). */
function technicalLines(r: MatchReportDto, teamId: string): string[] {
  const t = en();
  return r.incidents
    .filter((i) => !i.teamId || i.teamId === teamId)
    .map((i) => `${gameTag(i.gameNumber)}${t(`discipline.incidentTypes.${i.type}`, { defaultValue: i.type })} – ${i.description}${minutes(i.durationSeconds)}`);
}

function behaviorLines(r: MatchReportDto, teamId: string): string[] {
  const t = en();
  return r.behavior
    .filter((b) => b.teamId === teamId)
    .map((b) => {
      const type = b.kind === 'Penalty' ? `Penalty: ${t(`discipline.penaltyTypes.${b.type}`, { defaultValue: b.type })}` : `Violation: ${b.type}`;
      return `${gameTag(b.gameNumber)}${type}${b.playerName ? ` (${b.playerName})` : ''} – ${b.description}`;
    });
}

const RESULT_TYPES: Record<string, string> = {
  MatchLoss: 'Match loss',
  Forfeit: 'Forfeit',
  Walkover: 'Walkover',
  Disqualification: 'Disqualification',
  Adjusted: 'Adjusted',
  Voided: 'Voided',
};

function finalResult(r: MatchReportDto, teamId: string): string {
  const type = RESULT_TYPES[r.resultType];
  if (r.resultType === 'Voided') return 'Voided';
  const outcome = !r.winnerTeamId ? '' : r.winnerTeamId === teamId ? 'Winner' : 'Loser';
  return [outcome, type].filter(Boolean).join(' – ');
}

function totalScore(r: MatchReportDto, teamId: string): string {
  const own = teamId === r.teamA.id ? r.teamAScore : r.teamBScore;
  const other = teamId === r.teamA.id ? r.teamBScore : r.teamAScore;
  const opp = opponent(r, teamId);
  const self = teamId === r.teamA.id ? r.teamA : r.teamB;
  return `${self.shortName} ${own} – ${other} ${opp.shortName}`;
}

function Lines({ lines }: { lines: string[] }) {
  return (
    <>
      {lines.map((l, i) => (
        <div key={i}>{l}</div>
      ))}
    </>
  );
}

/** One A4 page; `compact` for BO7 (narrow game columns). */
function Page({ children, compact }: { children: ReactNode; compact?: boolean }) {
  return <section className={`mr-page${compact ? ' mr-page--compact' : ''}`}>{children}</section>;
}

/**
 * MATCH REPORT of one team (template "[AIC 2026] MATCH REPORT"): one column per game of the Best Of, sides, side
 * selection signature, bans, picks, result per game, technical problems, behaviour, final result, score and signatures.
 */
/** The team's signature on the camp selection of a game, or why there is none (ADR-049). */
function CampSignCell({ game, teamId }: { game: ReportGameDto | undefined; teamId: string }) {
  const sign = game?.campSigns?.find((s) => s.teamId === teamId);
  const url = useCampSignatureUrl(sign?.signed ? game!.gameId : null, teamId, sign?.signedAt);
  if (!sign) return null;
  if (sign.signed) return url ? <img className="mr-sign-img" src={url} alt="" /> : null;
  if (sign.confirmation === 'TimedOut') return <span className="mr-sign-note">(Time out)</span>;
  if (sign.confirmation === 'RefereeAssisted') return <span className="mr-sign-note">(Referee)</span>;
  return null;
}

export function MatchReportSheet({ report: r, team }: { report: MatchReportDto; team: ReportTeamDto }) {
  const games = Array.from({ length: Math.max(r.bestOf, r.games.length) }, (_, i) => i + 1);
  const game = (n: number) => r.games.find((g) => g.gameNumber === n);
  const bans = banRows(r);
  const span = games.length;
  const half = Math.ceil((span + 1) / 2);
  const technical = technicalLines(r, team.id);
  const behavior = behaviorLines(r, team.id);

  return (
    <Page compact={span > 5}>
      <ReportLogo r={r} />
      <table className="mr-table">
        <colgroup>
          <col className="mr-col-label" />
          {games.map((n) => (
            <col key={n} />
          ))}
        </colgroup>
        <tbody>
          <tr>
            <th colSpan={span + 1} className="mr-title">
              MATCH REPORT
            </th>
          </tr>
          <tr>
            <th>Date &amp; Time</th>
            <td colSpan={span}>{dateTime(startOf(r))}</td>
          </tr>
          <tr>
            <th>Event</th>
            <td colSpan={span}>{r.header.title}</td>
          </tr>
          <tr>
            <th>Stage</th>
            <td colSpan={span}>{r.header.stageName ?? ''}</td>
          </tr>
          <tr>
            <th>BO</th>
            <td colSpan={span}>{r.bestOf}</td>
          </tr>
          <tr>
            <th>Team</th>
            <td colSpan={span} className="mr-strong">
              {teamLabel(team)}
            </td>
          </tr>
          <tr>
            <th>Game</th>
            {games.map((n) => (
              <td key={n} className="mr-center mr-strong">
                Game {n}
              </td>
            ))}
          </tr>
          <tr>
            <th>Red/Blue</th>
            {games.map((n) => (
              <td key={n} className="mr-center">
                {sideCell(game(n), team.id)}
              </td>
            ))}
          </tr>
          <tr className="mr-sign-row">
            <th>Sign for Camp Selection</th>
            {games.map((n) => (
              <td key={n} className="mr-center">
                <CampSignCell game={game(n)} teamId={team.id} />
              </td>
            ))}
          </tr>
          {Array.from({ length: bans }, (_, i) => (
            <tr key={`b${i}`}>
              {i === 0 && <th rowSpan={bans}>Ban</th>}
              {games.map((n) => (
                <td key={n} className="mr-center">
                  {heroCell(game(n), team.id, 'Ban', i)}
                </td>
              ))}
            </tr>
          ))}
          {Array.from({ length: PICKS }, (_, i) => (
            <tr key={`p${i}`}>
              {i === 0 && <th rowSpan={PICKS}>Pick</th>}
              {games.map((n) => (
                <td key={n} className="mr-center">
                  {heroCell(game(n), team.id, 'Pick', i)}
                </td>
              ))}
            </tr>
          ))}
          <tr>
            <th>Winner/Loser</th>
            {games.map((n) => (
              <td key={n} className="mr-center">
                {resultCell(game(n), team.id)}
              </td>
            ))}
          </tr>
          <tr className="mr-text-row">
            <th>Technical problems (if any)</th>
            <td colSpan={span}>
              <Lines lines={technical} />
            </td>
          </tr>
          <tr className="mr-text-row">
            <th>Behavior (if any)</th>
            <td colSpan={span}>
              <Lines lines={behavior} />
            </td>
          </tr>
          <tr>
            <th>Final result</th>
            <td colSpan={span}>{finalResult(r, team.id)}</td>
          </tr>
          <tr>
            <th>Total Score</th>
            <td colSpan={span} className="mr-strong">
              {totalScore(r, team.id)}
            </td>
          </tr>
          <tr>
            <th colSpan={span + 1} className="mr-center">
              Signature Confirmation
            </th>
          </tr>
          <tr>
            <th colSpan={half} className="mr-center">
              Coach/ Captain
            </th>
            <th colSpan={span + 1 - half} className="mr-center">
              Referee
            </th>
          </tr>
          <tr>
            <td colSpan={half} className="mr-center mr-hint">
              (Signature and Full name)
            </td>
            <td colSpan={span + 1 - half} className="mr-center mr-hint">
              (Signature and Full name)
            </td>
          </tr>
          <tr className="mr-signature">
            <td colSpan={half} />
            <td colSpan={span + 1 - half} />
          </tr>
        </tbody>
      </table>
      <div className="mr-footer">
        {r.code} · {r.teamA.shortName} vs {r.teamB.shortName}
      </div>
    </Page>
  );
}

/** Teams with at least one substitution in the match: only they get a Replacement Report. */
export function teamsWithSubstitutions(r: MatchReportDto): ReportTeamDto[] {
  return [r.teamA, r.teamB].filter((t) => r.substitutions.some((s) => s.teamId === t.id));
}

/**
 * REPLACEMENT REPORT of one team (template "REPLACEMENT REPORT"): players out / in before each game from Game 2,
 * the notice and the coach / manager signature.
 */
export function ReplacementSheet({ report: r, team }: { report: MatchReportDto; team: ReportTeamDto }) {
  const t = en();
  const pos = (p: string) => t(`matches.positionShort.${p}`, { defaultValue: p });
  const games = Array.from({ length: Math.max(r.bestOf, r.games.length) - 1 }, (_, i) => i + 2);
  const subs = (n: number) => r.substitutions.filter((s) => s.teamId === team.id && s.gameNumber === n);

  return (
    <Page>
      <ReportLogo r={r} />
      <div className="mr-doc-title">REPLACEMENT REPORT</div>
      <table className="mr-table mr-table--replacement">
        <colgroup>
          <col className="mr-col-label" />
          <col />
          <col />
        </colgroup>
        <tbody>
          <tr>
            <th>Time</th>
            <td colSpan={2}>{longDate(startOf(r))}</td>
          </tr>
          <tr>
            <th>Tournament</th>
            <td colSpan={2}>{r.header.title}</td>
          </tr>
          <tr>
            <th>Match</th>
            <td colSpan={2}>
              {r.teamA.shortName} - {r.teamB.shortName}
              <span className="mr-muted"> ({r.code})</span>
            </td>
          </tr>
          <tr>
            <th>Team :</th>
            <td colSpan={2} className="mr-strong">
              {teamLabel(team)}
            </td>
          </tr>
          <tr>
            <th />
            <th className="mr-center">Out</th>
            <th className="mr-center">In</th>
          </tr>
          {games.map((n) => (
            <tr key={n} className="mr-sub-row">
              <th>Game {n}:</th>
              <td>
                {subs(n).map((s, i) => (
                  <div key={i}>
                    {s.outPlayer} <span className="mr-muted">({pos(s.position)})</span>
                  </div>
                ))}
              </td>
              <td>
                {subs(n).map((s, i) => (
                  <div key={i}>
                    {s.inPlayer} <span className="mr-muted">({pos(s.position)})</span>
                  </div>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mr-note">{r.header.replacementNote ?? DEFAULT_REPLACEMENT_NOTE}</p>
      <div className="mr-coach-sign">
        <div className="mr-strong">Sign of Coach/Manager</div>
        <div className="mr-coach-sign__space" />
      </div>
    </Page>
  );
}

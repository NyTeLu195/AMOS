import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Icon,
  Modal,
  PageHeader,
  Select,
  useToast,
  type Column,
} from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { TeamLogo } from '@/features/matches';
import { useTournaments } from '@/features/tournaments/api';
import { useErrorText, useFormat } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';
import { useRealtimeEvent } from '@/lib/realtime/RealtimeProvider';
import { DISCORD_CHANGED, discordApi, useDiscordStatus, useDiscordTeams, type DiscordCode, type DiscordTeamLink } from './api';
import './discord.css';

const TOURNAMENT_KEY = 'amos.discord.tournament';

/**
 * Discord bot (ADR-056): bot state and invite link, then the teams of a tournament with their channel. A link code
 * lets the team connect its channel with /amos connect; the page shows server, channel, language, tagged people / roles
 * and the delivery state. Route guarded by Discord.View / Discord.Manage; every change needs Discord.Manage.
 */
export default function DiscordPage() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const toast = useToast();
  const errorText = useErrorText();
  const queryClient = useQueryClient();
  const canManage = useAuth().hasPermission(Permissions.DiscordManage);
  const status = useDiscordStatus();
  const tournaments = useTournaments();
  const [tournamentId, setTournamentId] = useState<string>(() => localStorage.getItem(TOURNAMENT_KEY) ?? '');
  const teams = useDiscordTeams(tournamentId || undefined);
  const [code, setCode] = useState<{ team: DiscordTeamLink; code: DiscordCode } | null>(null);
  const [disconnect, setDisconnect] = useState<DiscordTeamLink | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Default to the first tournament; forget a remembered one that no longer exists.
  useEffect(() => {
    const list = tournaments.data;
    if (!list?.length) return;
    if (!list.some((x) => x.id === tournamentId)) setTournamentId(list[0].id);
  }, [tournaments.data, tournamentId]);
  useEffect(() => {
    if (tournamentId) localStorage.setItem(TOURNAMENT_KEY, tournamentId);
  }, [tournamentId]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['discord'] });
  useRealtimeEvent(DISCORD_CHANGED, () => void refresh());

  const run = async (key: string, action: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    try {
      await action();
      if (done) toast.success(done);
      await refresh();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const createCode = (team: DiscordTeamLink) =>
    run(`code:${team.teamId}`, async () => setCode({ team, code: await discordApi.createCode(tournamentId, team.teamId) }));

  const s = status.data;
  const allColumns: Column<DiscordTeamLink>[] = [
    {
      key: 'team',
      header: t('discord.columns.team'),
      sortValue: (r) => r.teamName,
      render: (r) => (
        <span className="row" style={{ gap: 8 }}>
          <TeamLogo name={r.teamName} src={r.teamLogo} size={22} />
          <span>
            <strong>{r.teamName}</strong>
            <span className="table__cell-sub mono">{r.teamCode}</span>
          </span>
        </span>
      ),
    },
    {
      key: 'channel',
      header: t('discord.columns.channel'),
      sortValue: (r) => (r.linkId ? `${r.guildName} ${r.channelName}` : null),
      render: (r) =>
        r.linkId ? (
          <span>
            {r.guildName}
            <span className="table__cell-sub">#{r.channelName}</span>
          </span>
        ) : (
          <span className="subtle">—</span>
        ),
    },
    {
      key: 'language',
      header: t('discord.columns.language'),
      className: 'nowrap',
      sortValue: (r) => r.language,
      render: (r) => (r.language ? t(`discord.language.${r.language}`) : '—'),
    },
    {
      key: 'mentions',
      header: t('discord.columns.mentions'),
      sortable: false,
      render: (r) =>
        !r.linkId ? (
          '—'
        ) : r.mentions.length === 0 ? (
          <span className="subtle">{t('discord.noMentions')}</span>
        ) : (
          <span className="discord-mentions">
            {r.mentions.map((m) => (
              <span key={m.id} className={`discord-mention discord-mention--${m.kind}`}>
                {m.kind === 'role' ? '@' : ''}
                {m.name}
                {canManage && (
                  <button
                    type="button"
                    className="discord-mention__remove"
                    aria-label={t('discord.removeMention', { name: m.name })}
                    title={t('discord.removeMention', { name: m.name })}
                    disabled={busy !== null}
                    onClick={() =>
                      void run(`mention:${m.id}`, () => discordApi.removeMention(r.linkId!, m.id), t('discord.done.mentionRemoved', { name: m.name }))
                    }
                  >
                    <Icon name="x" />
                  </button>
                )}
              </span>
            ))}
          </span>
        ),
    },
    {
      key: 'status',
      header: t('discord.columns.status'),
      className: 'nowrap',
      sortValue: (r) => r.status ?? '',
      render: (r) =>
        r.linkId ? (
          <span title={r.lastError ?? undefined}>
            <Badge tone={r.status === 'Error' ? 'danger' : 'success'} dot>
              {t(`discord.status.${r.status ?? 'Active'}`)}
            </Badge>
            {r.status === 'Error' && r.lastError && <span className="table__cell-sub discord-error">{r.lastError}</span>}
          </span>
        ) : (
          <span>
            <Badge tone="neutral">{t('discord.status.none')}</Badge>
            {r.codeExpiresAt && <span className="table__cell-sub">{t('discord.status.codePending', { time: fmt.dateTime(r.codeExpiresAt) })}</span>}
          </span>
        ),
    },
    {
      key: 'lastDelivered',
      header: t('discord.columns.lastDelivered'),
      className: 'nowrap',
      sortValue: (r) => r.lastDeliveredAt,
      render: (r) => (r.lastDeliveredAt ? fmt.dateTime(r.lastDeliveredAt) : '—'),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      sortable: false,
      render: (r) => (
        <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
          <Button size="sm" variant="ghost" icon="key" loading={busy === `code:${r.teamId}`} disabled={busy !== null} onClick={() => void createCode(r)}>
            {r.linkId ? t('discord.actions.newCode') : t('discord.actions.code')}
          </Button>
          {r.linkId && (
            <>
              <Button
                size="sm"
                variant="ghost"
                icon="send"
                loading={busy === `test:${r.linkId}`}
                disabled={busy !== null || !s?.connected}
                onClick={() => void run(`test:${r.linkId}`, () => discordApi.test(r.linkId!), t('discord.done.test'))}
              >
                {t('discord.actions.test')}
              </Button>
              <Button size="sm" variant="ghost" icon="x" disabled={busy !== null} onClick={() => setDisconnect(r)}>
                {t('discord.actions.disconnect')}
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  const columns = canManage ? allColumns : allColumns.filter((c) => c.key !== 'actions');

  const command = code ? `/amos connect code:${code.code.code} language:` : '';

  return (
    <div className="page">
      <PageHeader
        title={t('nav.discord')}
        subtitle={t('discord.subtitle')}
        actions={
          <Button icon="refresh" onClick={() => void refresh()} loading={(teams.isFetching || status.isFetching) && !teams.isLoading}>
            {t('common.refresh')}
          </Button>
        }
      />

      <Card title={t('discord.bot.title')}>
        {!s ? null : !s.configured ? (
          <Alert tone="warning">{t('discord.bot.notConfigured')}</Alert>
        ) : (
          <div className="stack-sm">
            <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
              <Badge tone={s.connected ? 'success' : 'danger'} dot>
                {s.connected ? t('discord.bot.connected', { name: s.botName ?? '?' }) : t('discord.bot.disconnected')}
              </Badge>
              {s.inviteUrl && (
                <a className="btn btn--sm" href={s.inviteUrl} target="_blank" rel="noreferrer">
                  <Icon name="plus" /> {t('discord.bot.invite')}
                </a>
              )}
              <span className="subtle">{t('discord.bot.inviteHint')}</span>
            </div>
            {s.lastError && !s.connected && <Alert tone="danger">{s.lastError}</Alert>}
            <div>
              <strong>{t('discord.bot.servers', { count: s.guilds.length })}:</strong>{' '}
              {s.guilds.length ? s.guilds.map((g) => g.name).join(', ') : <span className="subtle">{t('discord.bot.noServers')}</span>}
            </div>
            {!s.publicBaseUrl && <span className="subtle">{t('discord.bot.noPublicUrl')}</span>}
          </div>
        )}
      </Card>

      <Card flush>
        <div className="toolbar">
          <Select
            label={t('discord.tournament')}
            value={tournamentId}
            onChange={(e) => setTournamentId(e.target.value)}
            options={[
              ...(tournamentId ? [] : [{ value: '', label: t('discord.pickTournament') }]),
              ...(tournaments.data ?? []).map((x) => ({ value: x.id, label: x.name })),
            ]}
          />
        </div>
        <DataTable
          columns={columns}
          rows={teams.data}
          rowKey={(r) => r.teamId}
          loading={teams.isLoading}
          error={teams.error}
          onRetry={() => void teams.refetch()}
          empty={<EmptyState icon="users" title={t('discord.emptyTeams')} />}
        />
      </Card>

      <Modal
        open={code !== null}
        title={code ? t('discord.code.title', { team: code.team.teamName }) : ''}
        onClose={() => setCode(null)}
        footer={
          <Button variant="primary" onClick={() => setCode(null)}>
            {t('common.close')}
          </Button>
        }
      >
        {code && (
          <div className="stack-sm">
            <p>{t('discord.code.intro')}</p>
            <div className="discord-code">
              <code>
                {command}
                <span className="subtle">English | Tiếng Việt</span>
                {' mention:@…'}
              </code>
              <Button
                size="sm"
                icon="copy"
                onClick={() => void navigator.clipboard.writeText(command).then(() => toast.success(t('discord.code.copied')))}
              >
                {t('discord.code.copy')}
              </Button>
            </div>
            <div className="discord-code__value mono">{code.code.code}</div>
            <p className="subtle">{t('discord.code.expires', { time: fmt.dateTime(code.code.expiresAt) })}</p>
            <p className="subtle">{t('discord.code.steps')}</p>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={disconnect !== null}
        title={disconnect ? t('discord.confirmDisconnect.title', { team: disconnect.teamName }) : ''}
        message={disconnect ? t('discord.confirmDisconnect.message', { channel: disconnect.channelName }) : undefined}
        confirmLabel={t('discord.actions.disconnect')}
        tone="danger"
        requireReason={false}
        onConfirm={() =>
          run(`disconnect:${disconnect!.linkId}`, () => discordApi.disconnect(disconnect!.linkId!), t('discord.done.disconnected', { team: disconnect!.teamName }))
        }
        onClose={() => setDisconnect(null)}
      />
    </div>
  );
}

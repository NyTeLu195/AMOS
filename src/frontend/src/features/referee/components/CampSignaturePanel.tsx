import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Modal, SignaturePad } from '@/components/ui';
import { matchesApi, TeamLogo, teamName, useCampSignatureUrl, type CampSignatureView, type Guid, type LiveGame, type LiveSnapshot } from '@/features/matches';
import { useFormat } from '@/i18n/helpers';
import { useRefereeCommand } from '../hooks';

/**
 * "Sign for Camp Selection" on the referee desk (ADR-049): after Prepare (Game 1) both teams sign here, at the desk;
 * for later games the side chooser signs with its confirmation and the other team signs on receiving the side (ADR-053);
 * the referee can record one here (e.g. after an assist).
 * The signatures are printed on the Match Report.
 */
export function CampSignaturePanel({ snapshot, game, canSign }: { snapshot: LiveSnapshot; game: LiveGame; canSign: boolean }) {
  const { t } = useTranslation();
  const m = snapshot.match;
  const required = snapshot.settings?.campSignatureRequired ?? false;
  const signatures = (snapshot.campSignatures ?? []).filter((s) => s.gameId === game.id);
  const [signing, setSigning] = useState<Guid | null>(null);
  const [value, setValue] = useState<string | null>(null);
  const sign = useRefereeCommand(m.id, (args: { teamId: Guid; signature: string }) => matchesApi.signCamp(game.id, args.teamId, args.signature), 'referee.signature.saved');
  // Game 1 selection confirmed on the desk (ADR-051): signatures are final until the referee unlocks it.
  const locked = game.gameNumber === 1 && !!snapshot.selectionConfirmedAt;
  const editable = canSign && !locked && (game.status === 'Ready' || game.status === 'AwaitingConfirmation');
  const missing = [m.teamAId, m.teamBId].filter((id) => !signatures.some((s) => s.teamId === id)).length;

  const open = (teamId: Guid) => {
    setValue(null);
    setSigning(teamId);
  };
  const save = async () => {
    if (!signing || !value) return;
    if (await sign.run({ teamId: signing, signature: value })) setSigning(null);
  };

  return (
    <section className="stack-sm">
      <div className="row-between">
        <h3 className="ref-section-title">{t('referee.signature.title', { game: game.gameNumber })}</h3>
        <div className="row" style={{ gap: 6 }}>
          {locked && <Badge tone="success">{t('referee.signature.locked')}</Badge>}
          {required ? <Badge tone="warning">{t('referee.signature.required')}</Badge> : <Badge>{t('referee.signature.optional')}</Badge>}
        </div>
      </div>
      <div className="ref-signs">
        {[m.teamAId, m.teamBId].map((teamId) => (
          <SignCell
            key={teamId}
            gameId={game.id}
            teamId={teamId}
            name={teamName(m, teamId)}
            logo={teamId === m.teamAId ? m.teamALogo : m.teamBLogo}
            signature={signatures.find((s) => s.teamId === teamId) ?? null}
            onSign={editable ? () => open(teamId) : null}
          />
        ))}
      </div>
      {required && missing > 0 && game.gameNumber === 1 && !locked && <Alert tone="info">{t('referee.signature.beforeStart')}</Alert>}

      <Modal
        open={!!signing}
        title={signing ? t('referee.signature.dialogTitle', { team: teamName(m, signing), game: game.gameNumber }) : ''}
        onClose={() => setSigning(null)}
        busy={sign.isPending}
        footer={
          <>
            <Button onClick={() => setSigning(null)} disabled={sign.isPending}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" icon="check" loading={sign.isPending} disabled={!value} onClick={() => void save()}>
              {t('referee.signature.save')}
            </Button>
          </>
        }
      >
        <div className="stack">
          <p className="subtle" style={{ margin: 0 }}>
            {t('referee.signature.dialogHint')}
          </p>
          {signing && <SignaturePad key={signing} label={t('referee.signature.padLabel', { team: teamName(m, signing) })} height={220} onChange={setValue} />}
        </div>
      </Modal>
    </section>
  );
}

function SignCell({
  gameId,
  teamId,
  name,
  logo,
  signature,
  onSign,
}: {
  gameId: Guid;
  teamId: Guid;
  name: string;
  logo: string | null;
  signature: CampSignatureView | null;
  onSign: (() => void) | null;
}) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const url = useCampSignatureUrl(gameId, teamId, signature?.signedAt);
  return (
    <div className={`ref-sign${signature ? ' ref-sign--done' : ''}`}>
      <div className="row" style={{ gap: 8 }}>
        <TeamLogo src={logo} name={name} size={24} />
        <strong>{name}</strong>
        {signature ? <Badge tone="success">{t('referee.signature.signed')}</Badge> : <Badge tone="warning">{t('referee.signature.notSigned')}</Badge>}
      </div>
      <div className="ref-sign__img">{url ? <img className="sig-thumb" src={url} alt={t('referee.signature.imageAlt', { team: name })} /> : <span className="subtle">—</span>}</div>
      <div className="row-between">
        <span className="subtle">
          {signature
            ? `${fmt.dateTime(signature.signedAt)} · ${signature.source === 'Referee' ? t('referee.signature.atDesk') : t('referee.signature.byTeam')}`
            : ''}
        </span>
        {onSign && (
          <Button size="sm" variant={signature ? 'ghost' : 'primary'} icon="edit" onClick={onSign}>
            {signature ? t('referee.signature.resign') : t('referee.signature.sign')}
          </Button>
        )}
      </div>
    </div>
  );
}

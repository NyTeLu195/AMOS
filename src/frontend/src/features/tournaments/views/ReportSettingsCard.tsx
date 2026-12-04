import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, Input, TextArea, useToast } from '@/components/ui';
import { useInvalidatingMutation } from '@/features/admin/api';
import { DEFAULT_REPLACEMENT_NOTE } from '@/features/match-report/defaults';
import { ImageUploadButton } from '@/features/teams/components/shared';
import { useErrorText } from '@/i18n/helpers';
import { apiBase } from '@/lib/api/config';
import { tournamentKeys, tournamentsApi } from '../api';
import type { TournamentDto } from '../types';

/**
 * Match reports of the tournament (ADR-048): header image (wide banner, falls back to the tournament logo), event title
 * and the notice under the Replacement Report. Each tournament brands its own reports.
 */
export function ReportSettingsCard({ tournament: tr, canManage }: { tournament: TournamentDto; canManage: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const errorText = useErrorText();
  const [title, setTitle] = useState(tr.reportTitle ?? '');
  const [note, setNote] = useState(tr.replacementNote ?? '');
  useEffect(() => {
    setTitle(tr.reportTitle ?? '');
    setNote(tr.replacementNote ?? '');
  }, [tr.reportTitle, tr.replacementNote]);

  const upload = useInvalidatingMutation((file: File) => tournamentsApi.uploadReportLogo(tr.id, file), [tournamentKeys.all]);
  const remove = useInvalidatingMutation(() => tournamentsApi.removeReportLogo(tr.id), [tournamentKeys.all]);
  const save = useInvalidatingMutation(
    () => tournamentsApi.setReportSettings(tr.id, { reportTitle: title.trim() || null, replacementNote: note.trim() || null }),
    [tournamentKeys.all],
  );
  const dirty = title.trim() !== (tr.reportTitle ?? '') || note.trim() !== (tr.replacementNote ?? '');
  const logo = tr.reportLogoPath ?? tr.logoPath;

  return (
    <Card
      title={t('tournaments.report.title')}
      subtitle={t('tournaments.report.subtitle')}
      actions={
        canManage && (
          <div className="row">
            {tr.reportLogoPath && (
              <Button size="sm" variant="ghost" icon="x" loading={remove.isPending} onClick={() => remove.mutate(undefined, { onError: (e) => toast.error(errorText(e)) })}>
                {t('tournaments.report.removeLogo')}
              </Button>
            )}
            <ImageUploadButton label={t('tournaments.report.uploadLogo')} onUpload={(f) => upload.mutateAsync(f)} />
          </div>
        )
      }
    >
      <div className="stack">
        <div className="tr-report-logo">
          {logo ? <img src={`${apiBase}${logo}`} alt="" /> : <span className="muted">{t('tournaments.report.noLogo')}</span>}
        </div>
        <div className="subtle">{tr.reportLogoPath ? t('tournaments.report.logoCustom') : t('tournaments.report.logoFallback')}</div>
        <Input
          label={t('tournaments.report.eventTitle')}
          value={title}
          maxLength={200}
          optional
          placeholder={tr.name}
          hint={t('tournaments.report.eventTitleHint')}
          disabled={!canManage}
          onChange={(e) => setTitle(e.target.value)}
        />
        <TextArea
          label={t('tournaments.report.replacementNote')}
          value={note}
          maxLength={1000}
          optional
          rows={3}
          placeholder={DEFAULT_REPLACEMENT_NOTE}
          hint={t('tournaments.report.replacementNoteHint')}
          disabled={!canManage}
          onChange={(e) => setNote(e.target.value)}
        />
        {canManage && (
          <div>
            <Button
              variant="primary"
              icon="check"
              disabled={!dirty}
              loading={save.isPending}
              onClick={() =>
                save.mutate(undefined, {
                  onSuccess: () => toast.success(t('tournaments.report.saved')),
                  onError: (e) => toast.error(errorText(e)),
                })
              }
            >
              {t('common.save')}
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}

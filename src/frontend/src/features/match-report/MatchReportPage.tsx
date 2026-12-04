import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { Alert, Button, ErrorState, LoadingState, useToast } from '@/components/ui';
import { useErrorText } from '@/i18n/helpers';
import { api } from '@/lib/api/client';
import { MatchReportSheet, ReplacementSheet, teamsWithSubstitutions } from './components/ReportSheets';
import type { MatchReportDto } from './types';
import './matchReport.css';

const fetchReport = (matchId: string) => api.get<MatchReportDto>(`/api/matches/${encodeURIComponent(matchId)}/report`);

/**
 * Printable match reports (ADR-048): Match Report of both teams, then a Replacement Report for each team that
 * substituted. One document per match: print it (or "Save as PDF" in the print dialog) or download it as a PDF file.
 */
export default function MatchReportPage() {
  const { matchId = '' } = useParams();
  const { t } = useTranslation();
  const toast = useToast();
  const errorText = useErrorText();
  const pagesRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);
  const report = useQuery({ queryKey: ['match-report', matchId], queryFn: () => fetchReport(matchId), enabled: !!matchId, retry: false });
  const r = report.data;
  const fileName = r ? `${r.code}_${r.teamA.shortName}_vs_${r.teamB.shortName}_Match_Report`.replace(/[^\p{L}\p{N}_-]+/gu, '_') : 'Match_Report';

  // The print dialog proposes the document title as the PDF file name.
  useEffect(() => {
    const previous = document.title;
    document.title = fileName;
    return () => {
      document.title = previous;
    };
  }, [fileName]);

  if (report.isLoading) return <LoadingState />;
  if (report.error || !r) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;

  const replacements = teamsWithSubstitutions(r);
  const download = async () => {
    const pages = Array.from(pagesRef.current?.querySelectorAll<HTMLElement>('.mr-page') ?? []);
    setDownloading(true);
    try {
      const { downloadReportPdf } = await import('./pdf');
      await downloadReportPdf(pages, `${fileName}.pdf`);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="mr-screen">
      <div className="mr-toolbar">
        <div className="mr-toolbar__info">
          <div className="mr-toolbar__title">
            {t('matchReport.title')} · <span className="mono">{r.code}</span> · {r.teamA.shortName} vs {r.teamB.shortName}
          </div>
          <div className="subtle">
            {t('matchReport.contents', { teams: 2, replacements: replacements.length })}
            {replacements.length > 0 && ` (${replacements.map((x) => x.shortName).join(', ')})`}
          </div>
        </div>
        <div className="row">
          <Link to="/referee" className="btn btn--ghost btn--sm">
            {t('matchReport.back')}
          </Link>
          <Button icon="printer" onClick={() => window.print()}>
            {t('matchReport.print')}
          </Button>
          <Button variant="primary" icon="download" loading={downloading} onClick={() => void download()}>
            {t('matchReport.download')}
          </Button>
        </div>
      </div>
      {r.status !== 'Completed' && (
        <div className="mr-toolbar-alert">
          <Alert tone="warning">{t('matchReport.notCompleted')}</Alert>
        </div>
      )}
      <div className="mr-pages" ref={pagesRef}>
        <MatchReportSheet report={r} team={r.teamA} />
        <MatchReportSheet report={r} team={r.teamB} />
        {replacements.map((team) => (
          <ReplacementSheet key={team.id} report={r} team={team} />
        ))}
      </div>
    </div>
  );
}

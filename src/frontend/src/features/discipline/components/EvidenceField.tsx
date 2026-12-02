import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ErrorAlert, FieldShell, Icon, useToast } from '@/components/ui';
import { useErrorText } from '@/i18n/helpers';
import { ApiError } from '@/lib/api/errors';
import { openProtectedFile, useProtectedFileUrl } from '@/lib/api/useProtectedFile';
import { disciplineApi } from '../api';
import { evidenceName } from '../utils';
import '../discipline.css';

const EVIDENCE_ENDPOINT = '/api/discipline/evidence';
const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,application/pdf,video/mp4';
const MAX_BYTES = 50 * 1024 * 1024;

function isImage(path: string) {
  return /\.(png|jpe?g|webp|gif)$/i.test(path);
}

/** Thumbnail for an image evidence file (fetched with the bearer token). */
function EvidenceThumb({ path }: { path: string }) {
  const { url } = useProtectedFileUrl(isImage(path) ? EVIDENCE_ENDPOINT : null, { path });
  if (!isImage(path)) return <Icon name="file" size={16} />;
  return url ? <img className="evidence__thumb" src={url} alt="" /> : <Icon name="file" size={16} />;
}

/** Opens a private evidence file in a new tab. */
export function useOpenEvidence() {
  const toast = useToast();
  const errorText = useErrorText();
  return (path: string) => {
    openProtectedFile(EVIDENCE_ENDPOINT, { path }).catch((e) => toast.error(errorText(e)));
  };
}

/** Read-only list of evidence files with open buttons. */
export function EvidenceList({ paths }: { paths: string[] }) {
  const { t } = useTranslation();
  const open = useOpenEvidence();
  if (paths.length === 0) return <span className="subtle">{t('discipline.evidence.empty')}</span>;
  return (
    <ul className="evidence">
      {paths.map((p) => (
        <li key={p} className="evidence__item">
          <EvidenceThumb path={p} />
          <span className="mono evidence__name" title={p}>
            {evidenceName(p)}
          </span>
          <Button size="sm" variant="ghost" icon="eye" onClick={() => open(p)}>
            {t('discipline.evidence.open')}
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** Upload + list of private evidence files (§44). Values are the stored relative paths. */
export function EvidenceField({
  value,
  onChange,
  disabled,
  label,
  max,
}: {
  value: string[];
  onChange: (paths: string[]) => void;
  disabled?: boolean;
  label?: string;
  /** Maximum number of files (1 for a single evidence path). */
  max?: number;
}) {
  const { t } = useTranslation();
  const open = useOpenEvidence();
  const input = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const full = max !== undefined && value.length >= max;

  const upload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setUploading(true);
    try {
      const added: string[] = [];
      for (const file of Array.from(files).slice(0, max ? Math.max(0, max - value.length) : undefined)) {
        if (file.size > MAX_BYTES) {
          setError(new ApiError(413, 'FILE_TOO_LARGE', { maxBytes: MAX_BYTES }));
          continue;
        }
        const result = await disciplineApi.uploadEvidence(file);
        added.push(result.path);
      }
      if (added.length > 0) onChange([...value, ...added]);
    } catch (e) {
      setError(e);
    } finally {
      setUploading(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <FieldShell id={fieldId} label={label ?? t('discipline.evidence.label')} optional hint={t('discipline.evidence.hint')}>
      <div className="stack-sm">
        {value.length > 0 && (
          <ul className="evidence">
            {value.map((p) => (
              <li key={p} className="evidence__item">
                <EvidenceThumb path={p} />
                <span className="mono evidence__name" title={p}>
                  {evidenceName(p)}
                </span>
                <Button size="sm" variant="ghost" icon="eye" onClick={() => open(p)}>
                  {t('discipline.evidence.open')}
                </Button>
                {!disabled && (
                  <Button
                    size="sm"
                    variant="danger-ghost"
                    iconOnly
                    icon="x"
                    label={t('discipline.evidence.remove')}
                    onClick={() => onChange(value.filter((x) => x !== p))}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        {!disabled && !full && (
          <div className="row">
            <input
              ref={input}
              type="file"
              accept={ACCEPT}
              multiple={max === undefined || max > 1}
              hidden
              onChange={(e) => void upload(e.target.files)}
            />
            <Button size="sm" icon="plus" loading={uploading} onClick={() => input.current?.click()}>
              {uploading ? t('discipline.evidence.uploading') : t('discipline.evidence.upload')}
            </Button>
          </div>
        )}
        <ErrorAlert error={error} />
      </div>
    </FieldShell>
  );
}

import { useTranslation } from 'react-i18next';
import { Badge, Card, ErrorState, LoadingState, useToast } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { DesktopPolicyForm, usePolicySummary } from '@/features/desktop/DesktopPolicyForm';
import { useErrorText } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';
import type { SetDesktopPolicyRequest } from '@/lib/api/types';
import { identityAdminApi, identityKeys, useDesktopPolicy, useInvalidatingMutation } from '../api';

/** Reminder / lock policy of the strategy-room apps (ADR-047); the referee desk edits the same setting. */
export function DesktopPolicyCard() {
  const { t } = useTranslation();
  const toast = useToast();
  const errorText = useErrorText();
  const summary = usePolicySummary();
  const { hasPermission } = useAuth();
  const query = useDesktopPolicy();
  const mutation = useInvalidatingMutation((body: SetDesktopPolicyRequest) => identityAdminApi.setDesktopPolicy(body), [identityKeys.desktopPolicy]);

  const save = async (body: SetDesktopPolicyRequest) => {
    try {
      await mutation.mutateAsync(body);
      toast.success(t('desktopPolicy.saved'));
    } catch (error) {
      toast.error(errorText(error));
    }
  };

  return (
    <Card
      title={t('desktopPolicy.title')}
      subtitle={t('desktopPolicy.subtitle')}
      actions={query.data ? <Badge tone={query.data.enforceLock ? 'warning' : 'neutral'}>{summary(query.data)}</Badge> : null}
    >
      {query.isLoading ? (
        <LoadingState />
      ) : query.error || !query.data ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <div style={{ maxWidth: 480 }}>
          <DesktopPolicyForm policy={query.data} canEdit={hasPermission(Permissions.DevicesManage)} onSave={save} />
        </div>
      )}
    </Card>
  );
}

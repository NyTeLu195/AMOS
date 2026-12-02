import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/ui';
import { useErrorText } from '@/i18n/helpers';
import { isApiError } from '@/lib/api/errors';
import { matchKeys, matchesApi, useMatchCommand, type Guid } from '@/features/matches';
import type { HeroFull } from './logic';

/**
 * Referee command: `useMatchCommand` (refetches every query of the match on success and on 409/422) +
 * an error toast. `run` resolves to true on success; dialogs that show errors inline use `mutateAsync`.
 */
export function useRefereeCommand<TArgs, TResult>(matchId: Guid | null | undefined, fn: (args: TArgs) => Promise<TResult>, successKey?: string) {
  const { t } = useTranslation();
  const toast = useToast();
  const errorText = useErrorText();
  const mutation = useMatchCommand(matchId, fn);
  const { mutateAsync } = mutation;
  const run = useCallback(
    async (args: TArgs): Promise<boolean> => {
      try {
        await mutateAsync(args);
        if (successKey) toast.success(t(successKey));
        return true;
      } catch (error) {
        const message = errorText(error);
        // 409: someone else changed the match first; the snapshot was refetched by useMatchCommand.
        toast.error(isApiError(error) && error.status === 409 ? `${message} ${t('referee.conflictRefreshed')}` : message);
        return false;
      }
    },
    [mutateAsync, successKey, toast, t, errorText],
  );
  /** For dialogs: success toast, errors rethrown so the dialog shows them inline (and stays open). */
  const submit = useCallback(
    async (args: TArgs): Promise<TResult> => {
      const result = await mutateAsync(args);
      if (successKey) toast.success(t(successKey));
      return result;
    },
    [mutateAsync, successKey, toast, t],
  );
  return { ...mutation, run, submit };
}

/** Raw hero catalog (shares the cache of useHeroCatalog) — classes and positions for the editor filters. */
export function useHeroDtos() {
  return useQuery({
    queryKey: matchKeys.heroCatalog,
    queryFn: matchesApi.heroes,
    staleTime: 5 * 60_000,
    select: (heroes) => heroes as HeroFull[],
  });
}


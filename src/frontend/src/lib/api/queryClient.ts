import { QueryClient } from '@tanstack/react-query';
import { isApiError } from './errors';

/**
 * Server state cache. Snapshots are refetched on reconnect/resync (RealtimeProvider invalidates
 * everything), on window focus and on network recovery; 4xx responses are never retried.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
        retry: (failureCount, error) => {
          if (isApiError(error) && error.status >= 400 && error.status < 500) return false;
          return failureCount < 2;
        },
      },
      mutations: {
        retry: false,
      },
    },
  });
}

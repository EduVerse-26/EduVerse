'use client';

import { useQuery } from '@tanstack/react-query';
import { useAuth } from './auth-context';
import { useServerAuth } from './use-server-auth';
import { listNotificationsAction } from './notification-actions';

/** The signed-in user's notifications, refreshed while the tab is visible. */
export function useNotifications() {
  const { user } = useAuth();
  const { auth, ready } = useServerAuth();
  const query = useQuery({
    queryKey: ['notifications', user?.id],
    queryFn: () => listNotificationsAction(auth),
    enabled: ready,
    refetchInterval: 20_000,
  });
  const result = query.data;
  return {
    items: result?.success ? result.data.items : [],
    unread: result?.success ? result.data.unread : 0,
    error: result && !result.success ? result.error : null,
    isLoading: query.isLoading,
  };
}

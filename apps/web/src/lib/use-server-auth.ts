'use client';

import { useMemo } from 'react';
import { useAuth } from './auth-context';

/**
 * Credentials to pass to server actions. The server verifies `token` (Supabase access token);
 * `local` is only used in local development when Supabase is not configured.
 */
export function useServerAuth() {
  const { user, session } = useAuth();
  return useMemo(
    () => ({
      ready: !!user,
      auth: {
        token: session?.token || '',
        local: user ? { id: user.id, role: user.role, name: user.name, departmentId: user.departmentId } : undefined,
      },
    }),
    [user, session?.token]
  );
}

'use server';

import { createAdminClient, isSupabaseConfigured, updateLocalPassword } from '@eduverse/api';

/**
 * Sets a new password for the signed-in user and clears the first-login flag.
 * Shared by every role's /<role>/change-password page.
 *
 * With Supabase, the user is identified from their access token (verified server-side),
 * never from a client-supplied id, so one user can't change another user's password.
 */
export async function changeOwnPasswordAction(input: {
  accessToken: string;
  userId: string; // used only in local (no-Supabase) development mode
  newPassword: string;
}): Promise<{ success: boolean; error?: string }> {
  const { accessToken, newPassword } = input;

  if (!newPassword || newPassword.length < 8) {
    return { success: false, error: 'Password must be at least 8 characters long' };
  }

  if (!isSupabaseConfigured()) {
    const ok = updateLocalPassword(input.userId, newPassword);
    return ok ? { success: true } : { success: false, error: 'Account not found' };
  }

  if (!accessToken) {
    return { success: false, error: 'Your session has expired. Please log in again.' };
  }

  const supabase = createAdminClient();

  const { data: userData, error: userErr } = await supabase.auth.getUser(accessToken);
  if (userErr || !userData?.user) {
    return { success: false, error: 'Your session has expired. Please log in again.' };
  }
  const userId = userData.user.id;

  const { error: authErr } = await supabase.auth.admin.updateUserById(userId, { password: newPassword });
  if (authErr) return { success: false, error: authErr.message };

  const { error: profileErr } = await supabase
    .from('profiles')
    .update({ must_change_password: false })
    .eq('id', userId);
  if (profileErr) return { success: false, error: profileErr.message };

  return { success: true };
}

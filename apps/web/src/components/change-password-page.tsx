'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { changeOwnPasswordAction } from '@/lib/change-password-action';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Eye, EyeOff, Lock, Check, X, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';

const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  hod: 'HOD',
  faculty: 'Faculty',
  student: 'Student',
};

/**
 * Change-password screen shared by all roles. Rendered without the dashboard chrome
 * (DashboardShell skips its layout on /<role>/change-password).
 */
export function ChangePasswordPage() {
  const { user, session, logout } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [show, setShow] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!user) return null; // DashboardShell redirects unauthenticated users to login

  const forced = !!user.mustChangePassword;
  const roleLabel = ROLE_LABELS[user.role] || 'your';

  const rules = [
    { ok: password.length >= 8, label: 'At least 8 characters' },
    { ok: /[A-Za-z]/.test(password) && /\d/.test(password), label: 'Contains a letter and a number' },
    { ok: !!password && password === confirmPassword, label: 'Passwords match' },
  ];
  const valid = rules.every(r => r.ok);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) {
      toast.error(rules.find(r => !r.ok)!.label + ' is required');
      return;
    }
    setIsSubmitting(true);
    try {
      const result = await changeOwnPasswordAction({
        accessToken: session?.token || '',
        userId: user.id,
        newPassword: password,
      });
      if (result.success) {
        toast.success('Password updated! Please log in with your new password.');
        await logout();
      } else {
        toast.error(result.error || 'Failed to update password');
      }
    } catch (err: any) {
      toast.error(err?.message || 'An error occurred');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen min-h-dvh flex items-center justify-center bg-muted/30 p-4 safe-top safe-bottom">
      <Card className="w-full max-w-md shadow-lg border-border/60">
        <CardHeader className="space-y-2 text-center pb-6">
          <div className="mx-auto w-12 h-12 bg-primary/10 rounded-full flex items-center justify-center mb-2">
            <Lock className="w-5 h-5 text-primary" />
          </div>
          <CardTitle className="text-2xl font-bold">{forced ? 'Set Your Password' : 'Change Password'}</CardTitle>
          <CardDescription className="text-sm">
            {forced
              ? `Welcome, ${user.name}! This is your first login. Please replace your temporary password to continue to the ${roleLabel} dashboard.`
              : `Choose a new password for your ${roleLabel} account.`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="new-password">New Password</Label>
              <div className="relative">
                <Input
                  id="new-password"
                  type={show ? 'text' : 'password'}
                  placeholder="Enter new password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-10"
                  autoFocus
                  required
                />
                <button
                  type="button"
                  onClick={() => setShow(s => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label={show ? 'Hide password' : 'Show password'}
                >
                  {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm-password">Confirm Password</Label>
              <Input
                id="confirm-password"
                type={show ? 'text' : 'password'}
                placeholder="Re-enter new password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>

            <ul className="space-y-1">
              {rules.map(r => (
                <li key={r.label} className={`flex items-center gap-1.5 text-xs ${r.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}`}>
                  {r.ok ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                  {r.label}
                </li>
              ))}
            </ul>

            <Button type="submit" className="w-full mt-2" disabled={isSubmitting || !valid}>
              {isSubmitting ? 'Updating…' : 'Update Password'}
            </Button>
          </form>

          <div className="mt-5 flex items-center justify-between text-xs">
            {forced ? (
              <span className="text-muted-foreground">Signed in as {user.email}</span>
            ) : (
              <Link href={`/${user.role}`} className="flex items-center gap-1 text-muted-foreground hover:text-foreground">
                <ArrowLeft className="w-3.5 h-3.5" /> Back to dashboard
              </Link>
            )}
            <button type="button" onClick={() => logout()} className="text-muted-foreground hover:text-foreground underline-offset-2 hover:underline">
              Log out
            </button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { listUsersAction, updateUserAction, listDepartmentsAction } from '@/lib/admin-data-actions';
import { useAuth } from '@/lib/auth-context';
import { useServerAuth } from '@/lib/use-server-auth';
const unwrap = <T,>(r: { success: true; data: T } | { success: false; error: string }) => { if (!r.success) throw new Error(r.error); return r.data; };
import { phoneInputValue, PHONE_DIGITS } from '@eduverse/utils';
import { createAdminUserAction, deleteAdminUserAction, getEmailStatusAction, sendTestEmailAction } from './actions';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Search, UserPlus, Shield, User, GraduationCap, Users as UsersIcon,
  CheckCircle2, Mail, Copy, Check, KeyRound, Sparkles, RefreshCw, Building2,
  Trash2, Send, AlertTriangle, Radio, ExternalLink
} from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';

export default function UsersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [selectedRole, setSelectedRole] = useState<string>('all');

  const [isAddUserOpen, setIsAddUserOpen] = useState(false);
  const [newHod, setNewHod] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    departmentId: ''
  });

  const [createdHodResult, setCreatedHodResult] = useState<any | null>(null);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [editingUser, setEditingUser] = useState<any | null>(null);
  const [userToDelete, setUserToDelete] = useState<any | null>(null);

  // Email diagnostics modal states
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [testEmailAddress, setTestEmailAddress] = useState('');
  const [isSendingTestEmail, setIsSendingTestEmail] = useState(false);
  const [testEmailResult, setTestEmailResult] = useState<any | null>(null);

  const { logout } = useAuth();
  const { auth, ready } = useServerAuth();
  const { data: emailStatusResult, refetch: refetchEmailStatus } = useQuery({
    queryKey: ['adminEmailStatus'],
    queryFn: () => getEmailStatusAction(auth),
    enabled: ready,
  });
  const emailStatus = emailStatusResult?.success ? emailStatusResult : undefined;
  const { data: users, isLoading, isError: isUsersError, error: usersError } = useQuery({
    queryKey: ['adminAllUsers'],
    queryFn: async () => unwrap(await listUsersAction(auth)),
    enabled: ready,
  });

  const { data: departments } = useQuery({
    queryKey: ['adminDepartments'],
    queryFn: async () => unwrap(await listDepartmentsAction(auth)),
    enabled: ready,
  });

  const generateRandomPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#%';
    let pass = 'Hod@';
    for (let i = 0; i < 6; i++) {
      pass += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setNewHod(prev => ({ ...prev, password: pass }));
  };

  const createHodMutation = useMutation({
    mutationFn: async (hodData: typeof newHod) => {
      const res = await createAdminUserAction(auth, {
        name: hodData.name,
        email: hodData.email,
        phone: hodData.phone,
        password: hodData.password,
        departmentId: hodData.departmentId || undefined,
        role: 'hod',
      });
      if (!res.success) throw new Error(res.error);
      return res;
    },
    onSuccess: (res: any) => {
      queryClient.invalidateQueries({ queryKey: ['adminAllUsers'] });
      queryClient.invalidateQueries({ queryKey: ['adminDepartments'] });
      setIsAddUserOpen(false);
      setCreatedHodResult({ ...res.hod, emailResult: res.emailResult });
      if (res.emailResult?.success && res.emailResult?.mode !== 'development') {
        toast.success(`HOD account created! Credentials sent via email to ${res.hod.email}`);
      } else if (res.emailResult?.mode === 'development') {
        toast.warning(`HOD account created, but email was simulated (SMTP not configured). Share the temporary password below.`);
      } else {
        toast.warning(`HOD account created, but email failed: ${res.emailResult?.error || 'Unknown error'}`);
      }
    },
    onError: (err: any) => {
      toast.error(err.message || 'Failed to create HOD account');
    }
  });

  const updateUserMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string, data: any }) => unwrap(await updateUserAction(auth, id, data)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminAllUsers'] });
      setEditingUser(null);
      toast.success('User updated successfully');
    },
    onError: (err: any) => {
      toast.error(err.message || 'Failed to update user');
    }
  });

  const deleteUserMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await deleteAdminUserAction(auth, id);
      if (!res.success) throw new Error(res.error);
      return res;
    },
    onSuccess: (res: any) => {
      queryClient.invalidateQueries({ queryKey: ['adminAllUsers'] });
      queryClient.invalidateQueries({ queryKey: ['adminDepartments'] });
      setEditingUser(null);
      setUserToDelete(null);
      const name = res.deletedUser?.name || 'User';
      const email = res.deletedUser?.email || '';
      if (res.emailResult?.mode === 'smtp' || res.emailResult?.mode === 'resend') {
        toast.success(`User "${name}" deleted from database and notice emailed to ${email}.`);
      } else {
        toast.success(`User "${name}" permanently deleted and removed from database.`);
      }
    },
    onError: (err: any) => {
      toast.error(err.message || 'Failed to delete user');
      if (/stale demo|refresh/i.test(err?.message || '')) {
        setUserToDelete(null);
        queryClient.invalidateQueries({ queryKey: ['adminAllUsers'] });
      }
    }
  });

  const handleSendTestEmail = async () => {
    if (!testEmailAddress.trim()) {
      toast.error('Please enter a recipient email address.');
      return;
    }
    setIsSendingTestEmail(true);
    setTestEmailResult(null);
    try {
      const res = await sendTestEmailAction(auth, testEmailAddress);
      setTestEmailResult(res);
      if (res.success) {
        if (res.mode === 'development') {
          toast.info('Simulated mode: Test email logged to terminal console.');
        } else {
          toast.success(`Test email successfully delivered to ${testEmailAddress}! Check your inbox.`);
        }
      } else {
        toast.error(res.error || 'Failed to dispatch test email.');
      }
    } catch (err: any) {
      toast.error(err.message || 'An error occurred sending test email.');
    } finally {
      setIsSendingTestEmail(false);
    }
  };

  const filteredUsers = users?.filter(u => {
    const matchesSearch = u.name.toLowerCase().includes(search.toLowerCase()) ||
                          u.email.toLowerCase().includes(search.toLowerCase());
    const matchesRole = selectedRole === 'all' || u.role === selectedRole;
    return matchesSearch && matchesRole;
  }) || [];

  const getRoleIcon = (role: string) => {
    switch (role) {
      case 'admin': return <Shield className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />;
      case 'hod': return <UsersIcon className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />;
      case 'faculty': return <User className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />;
      case 'student': return <GraduationCap className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />;
      default: return <User className="w-3.5 h-3.5" />;
    }
  };

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'admin':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-purple-500/10 text-purple-700 dark:text-purple-400 border border-purple-500/20 capitalize">
            {getRoleIcon(role)}
            {role}
          </span>
        );
      case 'hod':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 capitalize">
            {getRoleIcon(role)}
            {role}
          </span>
        );
      case 'faculty':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20 capitalize">
            {getRoleIcon(role)}
            {role}
          </span>
        );
      case 'student':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 capitalize">
            {getRoleIcon(role)}
            {role}
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-muted text-muted-foreground border border-border capitalize">
            {getRoleIcon(role)}
            {role}
          </span>
        );
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedPassword(true);
    toast.success('Temporary password copied to clipboard');
    setTimeout(() => setCopiedPassword(false), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">User Directory</h1>
          <p className="text-sm text-muted-foreground mt-1">
            View all campus accounts. As Administrator, you can create and provision new Head of Department (HOD) accounts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="outline"
            className="gap-2 rounded-xl text-xs font-semibold shadow-xs border-border/80"
            onClick={() => setIsEmailModalOpen(true)}
          >
            <span className={`w-2 h-2 rounded-full ${emailStatus?.configured ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
            <Mail className="w-3.5 h-3.5 text-muted-foreground" />
            <span>{emailStatus?.configured ? emailStatus.provider : 'Email Setup (Simulated)'}</span>
          </Button>

          <Button
            className="gap-2 rounded-xl text-sm font-semibold shadow-xs"
            onClick={() => {
              const initialPass = 'Hod@' + Math.random().toString(36).substring(2, 7).toUpperCase() + '!';
              setNewHod({
                name: '',
                email: '',
                phone: '',
                password: initialPass,
                departmentId: ''
              });
              setIsAddUserOpen(true);
            }}
          >
            <UserPlus className="w-4 h-4" />
            Create HOD Account
          </Button>
        </div>
      </div>

      <Card className="rounded-2xl border-border/70 bg-card shadow-xs overflow-hidden">
        <CardHeader className="p-5 border-b border-border/60">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <CardTitle className="text-base font-bold text-foreground">All Campus Accounts</CardTitle>
              <CardDescription className="text-xs text-muted-foreground mt-0.5">
                {filteredUsers.length} {filteredUsers.length === 1 ? 'user' : 'users'} registered across all roles
              </CardDescription>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full sm:w-auto">
              {/* Role filter pills */}
              <div className="flex items-center gap-1 p-1 rounded-xl bg-muted/60 border border-border/60 text-xs">
                {['all', 'admin', 'hod', 'faculty', 'student'].map((r) => (
                  <button
                    key={r}
                    onClick={() => setSelectedRole(r)}
                    className={`px-2.5 py-1 rounded-lg font-medium capitalize transition-all ${
                      selectedRole === r
                        ? 'bg-card text-foreground shadow-xs font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  placeholder="Search users..."
                  className="pl-9 h-9 rounded-xl border-border/70 text-sm shadow-xs"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="font-semibold text-xs text-muted-foreground py-3 px-5">Name & Email</TableHead>
                <TableHead className="font-semibold text-xs text-muted-foreground py-3">Role</TableHead>
                <TableHead className="font-semibold text-xs text-muted-foreground py-3">Status</TableHead>
                <TableHead className="font-semibold text-xs text-muted-foreground py-3">Security Flag</TableHead>
                <TableHead className="font-semibold text-xs text-muted-foreground py-3 text-right pr-5">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={5} className="py-4 px-5 text-center text-xs text-muted-foreground">
                      Loading user accounts...
                    </TableCell>
                  </TableRow>
                ))
              ) : isUsersError ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 px-5 text-center text-sm">
                    <div className="space-y-3 max-w-md mx-auto">
                      <p className="text-destructive font-medium">
                        {(usersError as Error)?.message || 'Failed to load user accounts.'}
                      </p>
                      <Button variant="outline" size="sm" className="rounded-xl" onClick={() => logout()}>
                        Sign in again
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ) : filteredUsers.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                    No accounts found matching your filters.
                  </TableCell>
                </TableRow>
              ) : (
                filteredUsers.map((u) => (
                  <TableRow key={u.id} className="hover:bg-muted/40 transition-colors">
                    <TableCell className="py-3 px-5">
                      <div>
                        <p className="text-sm font-semibold text-foreground">{u.name}</p>
                        <p className="text-xs text-muted-foreground">{u.email}</p>
                      </div>
                    </TableCell>
                    <TableCell className="py-3">
                      {getRoleBadge(u.role)}
                    </TableCell>
                    <TableCell className="py-3">
                      <span className={`inline-flex items-center gap-1 text-xs font-medium ${
                        u.isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                      }`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${
                          u.isActive ? 'bg-emerald-500' : 'bg-slate-400'
                        }`} />
                        {u.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </TableCell>
                    <TableCell className="py-3">
                      {u.mustChangePassword ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
                          Password Reset Required
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground font-normal">Active & Verified</span>
                      )}
                    </TableCell>
                    <TableCell className="py-3 text-right pr-5">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 text-xs font-medium"
                          onClick={() => setEditingUser(u)}
                        >
                          Manage
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                          onClick={() => setUserToDelete(u)}
                          title={`Permanently delete ${u.name} from database`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* CREATE HOD DIALOG */}
      <Dialog open={isAddUserOpen} onOpenChange={setIsAddUserOpen}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <div className="flex items-center gap-2 mb-1">
              <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                <UsersIcon className="w-4 h-4" />
              </div>
              <DialogTitle className="text-lg font-bold">Create New HOD Account</DialogTitle>
            </div>
            <DialogDescription className="text-xs text-muted-foreground">
              Register a Head of Department. A faculty account with the same details is created too, so they can switch to the Faculty dashboard to take classes and post attendance. Login details will be emailed to them.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Full Name *</Label>
              <Input
                placeholder="e.g. Dr. Ramesh Gupta"
                value={newHod.name}
                onChange={(e) => setNewHod({...newHod, name: e.target.value})}
                className="h-9 rounded-xl text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Email Address (Login ID) *</Label>
              <Input
                type="email"
                placeholder="e.g. hod.physics@eduverse.edu"
                value={newHod.email}
                onChange={(e) => setNewHod({...newHod, email: e.target.value})}
                className="h-9 rounded-xl text-sm"
              />
              <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                <Mail className="w-3 h-3 text-primary" />
                Login credentials will be sent to this email.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Assign Department (Optional)</Label>
              <Select
                value={newHod.departmentId}
                onValueChange={(val) => setNewHod({...newHod, departmentId: val})}
              >
                <SelectTrigger className="h-9 rounded-xl text-sm">
                  <SelectValue placeholder="Select department to lead..." />
                </SelectTrigger>
                <SelectContent>
                  {departments?.map((dept) => (
                    <SelectItem key={dept.id} value={dept.id}>
                      {dept.name} ({dept.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Phone Number (Optional)</Label>
              <Input
                type="tel"
                inputMode="numeric"
                maxLength={PHONE_DIGITS}
                placeholder="e.g. 9876543210"
                value={newHod.phone}
                onChange={(e) => setNewHod({...newHod, phone: phoneInputValue(e.target.value)})}
                className="h-9 rounded-xl text-sm"
              />
              <p className="text-[11px] text-muted-foreground">10 digits, numbers only.</p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">Temporary Password *</Label>
                <button
                  type="button"
                  onClick={generateRandomPassword}
                  className="text-[11px] text-primary hover:underline flex items-center gap-1 font-medium"
                >
                  <RefreshCw className="w-3 h-3" />
                  Generate New
                </button>
              </div>
              <div className="relative">
                <Input
                  type="text"
                  placeholder="Temporary password"
                  value={newHod.password}
                  onChange={(e) => setNewHod({...newHod, password: e.target.value})}
                  className="h-9 rounded-xl text-sm font-mono pr-10"
                />
                <KeyRound className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2" />
              </div>
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-800 dark:text-amber-300">
                <strong>Mandatory Reset:</strong> The HOD will be forced to change this temporary password immediately upon their first sign-in.
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" className="rounded-xl" onClick={() => setIsAddUserOpen(false)}>
              Cancel
            </Button>
            <Button
              className="gap-1.5 rounded-xl font-semibold"
              onClick={() => createHodMutation.mutate(newHod)}
              disabled={!newHod.name.trim() || !newHod.email.trim() || !newHod.password.trim() || (newHod.phone.length > 0 && newHod.phone.length !== PHONE_DIGITS) || createHodMutation.isPending}
            >
              {createHodMutation.isPending ? (
                <>
                  <div className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                  <span>Provisioning & Sending Email...</span>
                </>
              ) : (
                <>
                  <Mail className="w-4 h-4" />
                  <span>Create HOD & Send Email</span>
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CREDENTIALS DISPATCHED SUCCESS DIALOG */}
      <Dialog open={!!createdHodResult} onOpenChange={(open) => !open && setCreatedHodResult(null)}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <div className={`w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-2 ${
              createdHodResult?.emailResult?.success && createdHodResult?.emailResult?.mode !== 'development'
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
            }`}>
              {createdHodResult?.emailResult?.success && createdHodResult?.emailResult?.mode !== 'development'
                ? <Mail className="w-6 h-6" />
                : <AlertTriangle className="w-6 h-6" />}
            </div>
            <DialogTitle className="text-center text-lg font-bold">
              {createdHodResult?.emailResult?.success && createdHodResult?.emailResult?.mode !== 'development'
                ? 'HOD Credentials Dispatched!'
                : 'HOD Account Created (Email Not Sent)'}
            </DialogTitle>
            <DialogDescription className="text-center text-xs text-muted-foreground">
              {createdHodResult?.emailResult?.success && createdHodResult?.emailResult?.mode !== 'development'
                ? 'The HOD account has been activated and official login credentials have been sent via email.'
                : createdHodResult?.emailResult?.statusMessage || 'Email delivery did not complete. Please copy and share the temporary password manually.'}
            </DialogDescription>
          </DialogHeader>

          {createdHodResult && (
            <div className="space-y-3 py-2">
              <div className="p-3.5 rounded-xl bg-muted/50 border border-border/70 space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">HOD Name:</span>
                  <span className="font-semibold text-foreground">{createdHodResult.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Email:</span>
                  <span className="font-semibold text-foreground">{createdHodResult.email}</span>
                </div>
                {createdHodResult.departmentName && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Department:</span>
                    <span className="font-semibold text-foreground">{createdHodResult.departmentName}</span>
                  </div>
                )}
                <div className="flex items-center justify-between pt-1 border-t border-border/50">
                  <span className="text-muted-foreground font-medium">Temporary Password:</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold bg-background px-2 py-0.5 rounded border border-border/70 text-foreground">
                      {createdHodResult.temporaryPassword}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0"
                      onClick={() => copyToClipboard(createdHodResult.temporaryPassword)}
                    >
                      {copiedPassword ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    </Button>
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-400/20 text-xs text-blue-800 dark:text-blue-300">
                <p className="font-semibold">Next Steps for HOD:</p>
                <p className="mt-0.5 text-[11px] text-blue-700/80 dark:text-blue-300/80">
                  1. HOD logs in at <code className="font-mono">/hod/login</code> using the temporary credentials.
                  <br />
                  2. System automatically redirects them to set a new permanent password.
                </p>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button className="w-full rounded-xl" onClick={() => setCreatedHodResult(null)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* EDIT USER DIALOG */}
      <Dialog open={!!editingUser} onOpenChange={(open) => !open && setEditingUser(null)}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Manage Account</DialogTitle>
            <DialogDescription>
              Update user details or deactivate account.
            </DialogDescription>
          </DialogHeader>
          {editingUser && (
            <div className="space-y-4 py-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Full Name</Label>
                <Input
                  value={editingUser.name}
                  onChange={(e) => setEditingUser({...editingUser, name: e.target.value})}
                  className="h-9 rounded-xl text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Email Address</Label>
                <Input
                  type="email"
                  value={editingUser.email}
                  onChange={(e) => setEditingUser({...editingUser, email: e.target.value})}
                  className="h-9 rounded-xl text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Role</Label>
                <div className="p-2.5 rounded-xl bg-muted/60 border border-border/60 flex items-center justify-between text-xs">
                  <span className="capitalize font-semibold text-foreground flex items-center gap-1.5">
                    {getRoleIcon(editingUser.role)}
                    {editingUser.role.toUpperCase()}
                  </span>
                  <span className="text-[11px] text-muted-foreground">Fixed</span>
                </div>
              </div>
            </div>
          )}
          <DialogFooter className="flex sm:justify-between items-center w-full">
            <Button
              variant="destructive"
              className="rounded-xl gap-1.5"
              onClick={() => {
                const target = editingUser;
                setEditingUser(null);
                setUserToDelete(target);
              }}
            >
              <Trash2 className="w-4 h-4" />
              <span>Delete User</span>
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" className="rounded-xl" onClick={() => setEditingUser(null)}>Cancel</Button>
              <Button
                className="rounded-xl font-semibold"
                onClick={() => updateUserMutation.mutate({ id: editingUser.id, data: editingUser })}
                disabled={!editingUser?.name || !editingUser?.email || updateUserMutation.isPending}
              >
                {updateUserMutation.isPending ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CONFIRM DELETE DIALOG */}
      <Dialog open={!!userToDelete} onOpenChange={(open) => !open && setUserToDelete(null)}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <div className="w-12 h-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto mb-2">
              <Trash2 className="w-6 h-6" />
            </div>
            <DialogTitle className="text-center text-lg font-bold">Delete Account Permanently?</DialogTitle>
            <DialogDescription className="text-center text-xs text-muted-foreground">
              This action permanently deletes the user from the database and authentication system. An account removal email will be dispatched to their address.
            </DialogDescription>
          </DialogHeader>

          {userToDelete && (
            <div className="p-3.5 rounded-xl bg-destructive/5 border border-destructive/20 text-xs space-y-2 my-2">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Full Name:</span>
                <span className="font-semibold text-foreground">{userToDelete.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Email:</span>
                <span className="font-semibold text-foreground">{userToDelete.email}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Role:</span>
                <span className="font-semibold capitalize text-foreground">{userToDelete.role}</span>
              </div>
              {userToDelete.departmentName && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Department:</span>
                  <span className="font-semibold text-foreground">{userToDelete.departmentName}</span>
                </div>
              )}
            </div>
          )}

          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-800 dark:text-amber-300">
            <strong>Warning:</strong> The user will immediately lose all access. If this user is an HOD, their department leadership assignment will be cleared.
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              className="rounded-xl"
              onClick={() => setUserToDelete(null)}
              disabled={deleteUserMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              className="rounded-xl font-semibold gap-1.5"
              onClick={() => userToDelete && deleteUserMutation.mutate(userToDelete.id)}
              disabled={deleteUserMutation.isPending}
            >
              {deleteUserMutation.isPending ? (
                <>
                  <div className="w-4 h-4 border-2 border-destructive-foreground/30 border-t-destructive-foreground rounded-full animate-spin" />
                  <span>Deleting from Database...</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4" />
                  <span>Yes, Delete User</span>
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* EMAIL CONFIGURATION & TEST MODAL */}
      <Dialog open={isEmailModalOpen} onOpenChange={setIsEmailModalOpen}>
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader>
            <div className="flex items-center gap-2 mb-1">
              <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                <Mail className="w-4 h-4" />
              </div>
              <DialogTitle className="text-lg font-bold">Email Dispatch & Diagnostics</DialogTitle>
            </div>
            <DialogDescription className="text-xs text-muted-foreground">
              Configure real email delivery so login details and notifications arrive at original inboxes.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            {/* Current Status Box */}
            <div className="p-3.5 rounded-xl bg-muted/50 border border-border/70 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground font-medium">Delivery Mode:</span>
                <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md font-semibold text-[11px] ${
                  emailStatus?.configured
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20'
                    : 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20'
                }`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${emailStatus?.configured ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                  {emailStatus?.configured ? 'Live Real-Email Mode' : 'Local Simulator Mode'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground font-medium">Active Provider:</span>
                <span className="font-semibold text-foreground">{emailStatus?.provider || 'Detecting...'}</span>
              </div>
              {emailStatus?.sender && (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground font-medium">Sender Address:</span>
                  <span className="font-mono text-foreground">{emailStatus.sender}</span>
                </div>
              )}
            </div>

            {/* Test Email Section */}
            <div className="p-3.5 rounded-xl border border-border/70 bg-card space-y-2.5">
              <p className="font-bold text-foreground text-xs">Send Test Email to Original Address</p>
              <p className="text-[11px] text-muted-foreground">
                Enter your real email address (e.g. your Gmail) to test live delivery:
              </p>
              <div className="flex gap-2">
                <Input
                  type="email"
                  placeholder="your-email@gmail.com"
                  value={testEmailAddress}
                  onChange={(e) => setTestEmailAddress(e.target.value)}
                  className="h-9 text-xs rounded-xl"
                />
                <Button
                  size="sm"
                  className="rounded-xl text-xs gap-1.5 shrink-0 font-semibold"
                  onClick={handleSendTestEmail}
                  disabled={isSendingTestEmail || !testEmailAddress.trim()}
                >
                  {isSendingTestEmail ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                      <span>Sending...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Send Test</span>
                    </>
                  )}
                </Button>
              </div>

              {testEmailResult && (
                <div className={`p-2.5 rounded-lg text-[11px] border ${
                  testEmailResult.success
                    ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-800 dark:text-emerald-300'
                    : 'bg-destructive/10 border-destructive/20 text-destructive'
                }`}>
                  {testEmailResult.statusMessage || testEmailResult.error}
                </div>
              )}
            </div>

            {/* Setup Instructions Box */}
            <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-400/20 space-y-2 text-blue-950 dark:text-blue-200">
              <p className="font-bold text-xs">How to send to Real Inboxes (e.g. Gmail):</p>
              <ol className="list-decimal list-inside space-y-1 text-[11px] leading-relaxed text-blue-900/90 dark:text-blue-300/90">
                <li>Go to your Google Account &gt; <strong>Security</strong> &gt; <strong>2-Step Verification</strong> &gt; <strong>App Passwords</strong>.</li>
                <li>Create an App Password named "EduVerse".</li>
                <li>In <code className="bg-background/80 px-1 py-0.5 rounded font-mono text-[10px]">.env.local (project root)</code>, add:</li>
              </ol>
              <pre className="p-2.5 rounded-lg bg-background/90 text-foreground font-mono text-[10px] overflow-x-auto border border-border/60">
{`SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=your_email@gmail.com
SMTP_PASS=your_16_char_app_password
EMAIL_FROM="EduVerse Admin <your_email@gmail.com>"`}
              </pre>
            </div>
          </div>

          <DialogFooter>
            <Button className="w-full rounded-xl" onClick={() => setIsEmailModalOpen(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

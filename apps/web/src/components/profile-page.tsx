'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Mail, Phone, Building2, BadgeCheck, GraduationCap, Hash, Users, Calendar, KeyRound, Briefcase, Sparkles, AlertCircle, Pencil, Check, X } from 'lucide-react';
import { getInitials, phoneInputValue, PHONE_DIGITS } from '@eduverse/utils';
import { toast } from 'sonner';
import { useServerAuth } from '@/lib/use-server-auth';
import { getMyProfileAction, updateMyPhoneAction } from '@/lib/profile-actions';
import { YEAR_LABELS } from '@/lib/resource-audience';

const ROLE_LABELS: Record<string, string> = { admin: 'Administrator', hod: 'Head of Department', faculty: 'Faculty', student: 'Student' };

function Row({ icon: Icon, label, children }: { icon: React.ElementType; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-3 border-b border-border/60 last:border-0">
      <Icon className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">{label}</p>
        <div className="text-sm text-foreground mt-0.5 break-words">{children}</div>
      </div>
    </div>
  );
}

/** "My Profile" page shared by every role. */
export function ProfilePage() {
  const { auth, ready } = useServerAuth();
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['myProfile'], queryFn: () => getMyProfileAction(auth), enabled: ready });
  const p = data?.success ? data.data : null;

  const [editingPhone, setEditingPhone] = useState(false);
  const [phone, setPhone] = useState('');
  useEffect(() => { if (p) setPhone(p.phone); }, [p]);

  const savePhone = useMutation({
    mutationFn: () => updateMyPhoneAction(auth, phone),
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success('Phone number updated');
      setEditingPhone(false);
      queryClient.invalidateQueries({ queryKey: ['myProfile'] });
    },
  });

  if (isLoading || !ready) {
    return <div className="max-w-3xl mx-auto space-y-4"><Skeleton className="h-32 rounded-2xl" /><Skeleton className="h-72 rounded-2xl" /></div>;
  }
  if (!p) {
    return (
      <div className="max-w-xl mx-auto flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
        <AlertCircle className="w-4 h-4" /> {data && !data.success ? data.error : 'Could not load your profile.'}
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <Card className="border border-border/70 overflow-hidden">
        <div className="h-20 bg-gradient-to-r from-primary/20 via-primary/10 to-transparent" />
        <CardContent className="px-6 pb-6 -mt-10">
          <div className="flex flex-col sm:flex-row sm:items-end gap-4">
            <Avatar className="w-20 h-20 border-4 border-background shadow-sm">
              <AvatarFallback className="text-xl font-bold bg-primary/10 text-primary">{getInitials(p.name || p.email)}</AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <h2 className="text-2xl font-bold tracking-tight truncate">{p.name || 'Unnamed user'}</h2>
              <div className="flex items-center gap-2 flex-wrap mt-1">
                <Badge variant="outline" className="bg-primary/5 text-primary border-primary/30">{ROLE_LABELS[p.role] || p.role}</Badge>
                {p.departmentCode && <Badge variant="outline">{p.departmentCode}</Badge>}
                <Badge variant={p.status === 'active' ? 'success' : 'secondary'} className="capitalize">{p.status}</Badge>
              </div>
            </div>
            <Button asChild variant="outline" size="sm" className="gap-1.5 self-start sm:self-auto">
              <Link href={`/${p.role}/change-password`}><KeyRound className="w-4 h-4" /> Change Password</Link>
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Card className="border border-border/70">
          <CardHeader className="pb-1"><CardTitle className="text-sm">Contact</CardTitle></CardHeader>
          <CardContent>
            <Row icon={Mail} label="Email">{p.email}</Row>
            <Row icon={Phone} label="Phone">
              {editingPhone ? (
                <div className="flex items-center gap-1.5 mt-1">
                  <Input type="tel" inputMode="numeric" maxLength={PHONE_DIGITS} value={phone} onChange={(e) => setPhone(phoneInputValue(e.target.value))} className="h-8 text-sm" placeholder="9876543210" autoFocus />
                  <Button size="icon" className="h-8 w-8 shrink-0" onClick={() => savePhone.mutate()} disabled={savePhone.isPending}><Check className="w-4 h-4" /></Button>
                  <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={() => { setEditingPhone(false); setPhone(p.phone); }}><X className="w-4 h-4" /></Button>
                </div>
              ) : (
                <span className="flex items-center gap-2">
                  {p.phone || <span className="text-muted-foreground">Not added</span>}
                  <button type="button" onClick={() => setEditingPhone(true)} className="text-muted-foreground hover:text-foreground" aria-label="Edit phone">
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                </span>
              )}
            </Row>
            {p.createdAt && <Row icon={Calendar} label="Member since">{new Date(p.createdAt).toLocaleDateString(undefined, { day: '2-digit', month: 'long', year: 'numeric' })}</Row>}
          </CardContent>
        </Card>

        <Card className="border border-border/70">
          <CardHeader className="pb-1"><CardTitle className="text-sm">{p.role === 'student' ? 'Academic' : 'Department'}</CardTitle></CardHeader>
          <CardContent>
            <Row icon={Building2} label="Department">{p.departmentName || <span className="text-muted-foreground">{p.role === 'admin' ? 'All departments' : 'Not assigned'}</span>}</Row>
            {p.role === 'student' ? (
              <>
                <Row icon={Hash} label="Roll number">{p.rollNumber || <span className="text-muted-foreground">Not assigned</span>}</Row>
                <Row icon={GraduationCap} label="Year">{p.academicYear ? YEAR_LABELS[p.academicYear] : <span className="text-muted-foreground">Not assigned</span>}</Row>
                <Row icon={Users} label="Section">{p.section ? `Section ${p.section}` : <span className="text-muted-foreground">Not assigned</span>}</Row>
              </>
            ) : p.role !== 'admin' ? (
              <>
                <Row icon={Briefcase} label="Designation">{p.designation || (p.role === 'hod' ? 'Head of Department' : <span className="text-muted-foreground">Not set</span>)}</Row>
                <Row icon={Sparkles} label="Specialization">{p.specialization || <span className="text-muted-foreground">Not set</span>}</Row>
              </>
            ) : (
              <Row icon={BadgeCheck} label="Access">Full institution administration</Row>
            )}
          </CardContent>
        </Card>
      </div>

      <p className="text-[11px] text-muted-foreground text-center">
        Name, department{p.role === 'student' ? ', year and section' : ''} are managed by your {p.role === 'student' || p.role === 'faculty' ? 'HOD' : 'administrator'}. Contact them to correct these details.
      </p>
    </div>
  );
}

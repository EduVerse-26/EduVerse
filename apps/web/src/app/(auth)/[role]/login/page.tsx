'use client';

import { useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, type LoginFormData } from '@eduverse/validation';
import { ROLES, ROLE_DASHBOARD_PATHS } from '@eduverse/config';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { GraduationCap, Eye, EyeOff, ArrowRight, Sparkles, CheckCircle2, Shield } from 'lucide-react';
import { toast } from 'sonner';

const ROLE_SHOWCASE: Record<string, { badge: string; heading: string; description: string; features: string[] }> = {
  admin: {
    badge: 'Admin portal',
    heading: 'Run the whole campus from one place.',
    description: 'Create departments, appoint HODs, manage every user account and send announcements across the institution.',
    features: ['Departments', 'HOD management', 'User accounts', 'Campus announcements'],
  },
  hod: {
    badge: 'HOD portal',
    heading: 'Lead your department with clarity.',
    description: 'Add students and faculty, allocate courses, build the timetable and spot at-risk students before it is too late.',
    features: ['Students & faculty', 'Course allocation', 'Timetable builder', 'Performance & at-risk'],
  },
  faculty: {
    badge: 'Faculty portal',
    heading: 'Teach, assess and mentor with ease.',
    description: 'Take attendance, run quizzes and coding exams, enter internal marks and share resources with your classes.',
    features: ['Attendance', 'Quizzes & coding exams', 'Internal marks', 'Assignments & resources'],
  },
  student: {
    badge: 'Student portal',
    heading: 'Your classes, exams and progress in one view.',
    description: 'Check your timetable and attendance, attempt quizzes and coding exams, submit assignments and track your performance.',
    features: ['Timetable & attendance', 'Quizzes & coding exams', 'Assignments', 'My performance'],
  },
};

export default function LoginPage() {
  const router = useRouter();
  const params = useParams();
  const currentRole = (params.role as string) || 'student';
  const roleTitle =
    ROLES.find((r) => r.value === currentRole)?.label ?? currentRole.charAt(0).toUpperCase() + currentRole.slice(1);
  const showcase = ROLE_SHOWCASE[currentRole] ?? ROLE_SHOWCASE.student;
  
  const { login } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { register, handleSubmit, formState: { errors } } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (data: LoginFormData) => {
    setIsSubmitting(true);
    try {
      const result = await login(data.email, data.password, currentRole);
      if (result.success) {
        if (result.user?.mustChangePassword) {
          toast.info('First-time login detected: Please set your permanent password.');
          router.push(`/${currentRole}/change-password`);
          return;
        }
        toast.success(`Welcome to EduVerse ${roleTitle} Portal!`);
        router.push(ROLE_DASHBOARD_PATHS[currentRole as keyof typeof ROLE_DASHBOARD_PATHS] || '/student');
      } else {
        toast.error(result.error || 'Login failed. Please verify your credentials.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen min-h-dvh flex flex-col lg:flex-row gap-6 p-4 sm:p-6 bg-background text-foreground safe-top safe-bottom safe-x">
      {/* Showcase panel */}
      <div className="hidden lg:flex lg:w-1/2 relative flex-col justify-between p-12 rounded-[32px] bg-card shadow-raised-lg overflow-hidden">
        {/* Soft clay shapes */}
        <div className="pointer-events-none absolute -top-24 -right-20 w-[420px] h-[420px] rounded-full bg-[radial-gradient(circle_at_35%_35%,#b9abe2_0%,#716be3_45%,#3049ee_100%)] opacity-90 shadow-raised-lg" />
        <div className="pointer-events-none absolute top-40 right-56 w-28 h-28 rounded-full bg-card shadow-raised" />
        <div className="pointer-events-none absolute -bottom-16 right-10 w-56 h-56 rounded-[48px] rotate-12 bg-background shadow-inset" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center shadow-accent">
            <GraduationCap className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-[-0.045em] leading-none">EduVerse</h1>
            <p className="font-mono text-[10px] tracking-wider uppercase text-muted-foreground mt-1.5">Unified Campus OS</p>
          </div>
        </div>

        <div className="relative z-10 my-auto py-12 max-w-lg">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-background shadow-inset-sm text-primary text-xs font-medium mb-7">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{showcase.badge}</span>
          </div>
          <h2 className="text-5xl font-semibold tracking-[-0.06em] leading-[1.02] mb-5">
            {showcase.heading}
          </h2>
          <p className="text-muted-foreground text-base leading-relaxed mb-9 max-w-md">
            {showcase.description}
          </p>
          <div className="grid grid-cols-2 gap-3.5">
            {showcase.features.map((feature) => (
              <div key={feature} className="flex items-center gap-2.5 px-4 py-3 rounded-full bg-card shadow-raised-sm text-sm font-medium">
                <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
                <span>{feature}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between font-mono text-[11px] text-muted-foreground">
          <p>© {new Date().getFullYear()} EduVerse</p>
          <p>Higher education suite</p>
        </div>
      </div>

      {/* Sign-in */}
      <div className="flex-1 flex items-center justify-center py-6 sm:p-6">
        <div className="w-full max-w-md space-y-7">
          <div className="lg:hidden flex items-center gap-3 justify-center">
            <div className="w-11 h-11 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center shadow-accent">
              <GraduationCap className="w-6 h-6" />
            </div>
            <div>
              <span className="text-xl font-semibold tracking-[-0.045em]">EduVerse</span>
              <p className="font-mono text-[10px] uppercase text-muted-foreground tracking-wider">Campus OS</p>
            </div>
          </div>

          <div className="text-center lg:text-left">
            <h2 className="text-3xl font-semibold tracking-[-0.05em]">Sign in to EduVerse</h2>
            <p className="text-sm text-muted-foreground mt-2">Choose your portal and enter your credentials.</p>
          </div>

          <div className="rounded-[28px] bg-card shadow-raised p-6 sm:p-7 space-y-5">
            <div className="grid grid-cols-4 gap-1 p-1 rounded-full bg-background shadow-inset">
              {ROLES.map((role) => {
                const isActive = role.value === currentRole;
                return (
                  <button
                    key={role.value}
                    type="button"
                    onClick={() => router.push(`/${role.value}/login`)}
                    className={`py-2 px-1.5 text-xs font-medium rounded-full transition-all text-center ${
                      isActive ? 'bg-card text-primary font-semibold shadow-raised-sm' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {role.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-background shadow-inset-sm text-xs text-muted-foreground">
              <Shield className="w-4 h-4 text-primary shrink-0" />
              <span>Signing in to the <strong className="text-foreground">{roleTitle} portal</strong>. Access is role-based.</span>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email" className="text-xs font-semibold pl-1">Email address</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="name@eduverse.edu"
                  {...register('email')}
                  className={`h-11 ${errors.email ? 'ring-2 ring-destructive/40' : ''}`}
                  autoComplete="email"
                />
                {errors.email && <p className="text-xs text-destructive mt-1 pl-1">{errors.email.message}</p>}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="password" className="text-xs font-semibold pl-1">Password</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter your password"
                    {...register('password')}
                    className={`h-11 pr-11 ${errors.password ? 'ring-2 ring-destructive/40' : ''}`}
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {errors.password && <p className="text-xs text-destructive mt-1 pl-1">{errors.password.message}</p>}
              </div>

              <Button type="submit" size="lg" className="w-full font-semibold" disabled={isSubmitting}>
                {isSubmitting ? (
                  <div className="w-5 h-5 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                ) : (
                  <span className="flex items-center justify-center gap-2">Sign in as {roleTitle}<ArrowRight className="w-4 h-4" /></span>
                )}
              </Button>
            </form>
          </div>

          <p className="text-xs text-center text-muted-foreground">
            Need an account or access? Contact your campus administrator.
          </p>
        </div>
      </div>
    </div>
  );
}

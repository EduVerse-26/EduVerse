'use client';

import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import type { User, UserRole, AuthSession } from '@eduverse/types';
import { login as apiLogin, logout as apiLogout, switchRole as apiSwitchRole, getAdminUsers, isSupabaseConfigured, createClientBrowser, getLocalAccount } from '@eduverse/api';

interface AuthContextType {
  user: User | null;
  session: AuthSession | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string, rolePath?: string) => Promise<{ success: boolean; error?: string; user?: User }>;
  logout: () => Promise<void>;
  switchRole: (role: UserRole) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    const stored = typeof window !== 'undefined' ? localStorage.getItem('eduverse_session') : null;
    let parsed: AuthSession | null = null;
    if (stored) {
      try { parsed = JSON.parse(stored) as AuthSession; } catch { localStorage.removeItem('eduverse_session'); }
    }

    const saveToken = (base: AuthSession, token: string, expiresAt?: number) => {
      const next: AuthSession = {
        ...base,
        token,
        expiresAt: expiresAt ? new Date(expiresAt * 1000).toISOString() : base.expiresAt,
      };
      localStorage.setItem('eduverse_session', JSON.stringify(next));
      return next;
    };

    if (!isSupabaseConfigured()) {
      if (parsed) { setSession(parsed); setUser(parsed.user); }
      setIsLoading(false);
      return;
    }

    // Supabase access tokens expire after ~1 hour. The Supabase client keeps a refreshable
    // session, so sync the latest token into our stored session (on load and on every refresh).
    const supabase = createClientBrowser();

    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (cancelled) return;
      if ((event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') && s?.access_token) {
        setSession(prev => {
          if (!prev || prev.token === s.access_token) return prev; // login() sets the initial session
          return saveToken(prev, s.access_token, s.expires_at);
        });
      } else if (event === 'SIGNED_OUT') {
        localStorage.removeItem('eduverse_session');
        setSession(null);
        setUser(null);
      }
    });
    unsubscribe = () => sub.subscription.unsubscribe();

    if (!parsed) {
      setIsLoading(false);
      return () => { cancelled = true; unsubscribe?.(); };
    }

    const base = parsed;
    supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      if (data.session?.access_token) {
        const next = saveToken(base, data.session.access_token, data.session.expires_at);
        setSession(next);
        setUser(next.user);
      } else {
        // Refresh token expired or signed out elsewhere → require a fresh login
        localStorage.removeItem('eduverse_session');
        setSession(null);
        setUser(null);
      }
      setIsLoading(false);
    });

    return () => { cancelled = true; unsubscribe?.(); };
  }, []);

  const login = useCallback(async (email: string, password: string, rolePath?: string) => {
    setIsLoading(true);
    try {
      if (isSupabaseConfigured()) {
        const supabase = createClientBrowser();
        const { data: authData, error } = await supabase.auth.signInWithPassword({ email, password });
        
        if (error) return { success: false, error: error.message };
        if (!authData?.user) return { success: false, error: 'Authentication failed. Please verify your credentials.' };
        
        // Fetch profile to make sure they match the requested role
        const { data: profile, error: profileErr } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', authData.user.id)
          .single();
        
        if (profileErr || !profile) {
          await supabase.auth.signOut();
          return { success: false, error: 'User profile not found in database.' };
        }

        if (rolePath && profile.role !== rolePath) {
          await supabase.auth.signOut();
          return { success: false, error: `Unauthorized: ${rolePath.toUpperCase()} access required.` };
        }

        const authenticatedUser: User = {
          id: profile.id,
          name: profile.full_name,
          email: profile.email,
          role: profile.role as UserRole,
          departmentId: profile.department_id || undefined,
          isActive: profile.status === 'active',
          createdAt: profile.created_at,
          mustChangePassword: profile.must_change_password,
        };

        const newSession = { 
          user: authenticatedUser, 
          token: authData.session?.access_token || '', 
          expiresAt: authData.session?.expires_at ? new Date(authData.session.expires_at * 1000).toISOString() : new Date(Date.now() + 86400000).toISOString() 
        };
        setSession(newSession);
        setUser(authenticatedUser);
        localStorage.setItem('eduverse_session', JSON.stringify(newSession));
        return { success: true, user: authenticatedUser };
      }

      // If Supabase is not configured yet, check local accounts registry (Admin & registered HODs)
      const normalizedEmail = email.trim().toLowerCase();
      const localAccount = getLocalAccount(normalizedEmail);
      if (localAccount && localAccount.password === password) {
        if (rolePath && rolePath !== localAccount.role) {
          return { success: false, error: `Unauthorized: ${rolePath.toUpperCase()} access required. Your account role is ${localAccount.role.toUpperCase()}.` };
        }

        const authenticatedUser: User = {
          id: localAccount.id,
          name: localAccount.name,
          email: localAccount.email,
          role: localAccount.role,
          departmentId: localAccount.departmentId,
          departmentName: localAccount.departmentName,
          isActive: true,
          createdAt: new Date().toISOString(),
          mustChangePassword: localAccount.mustChangePassword,
        };

        const newSession = {
          user: authenticatedUser,
          token: `eduverse-${localAccount.role}-token`,
          expiresAt: new Date(Date.now() + 86400000).toISOString(),
        };

        setSession(newSession);
        setUser(authenticatedUser);
        localStorage.setItem('eduverse_session', JSON.stringify(newSession));
        return { success: true, user: authenticatedUser };
      }

      return { 
        success: false, 
        error: 'Invalid credentials. Please verify your email and password.' 
      };
    } finally {
      setIsLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    const currentRole = user?.role || 'student';
    
    if (isSupabaseConfigured()) {
      try {
        const supabase = createClientBrowser();
        await supabase.auth.signOut();
      } catch (err) {
        console.warn('Supabase signOut error:', err);
      }
    }
    
    setSession(null);
    setUser(null);
    localStorage.removeItem('eduverse_session');
    router.push(`/${currentRole}/login`);
  }, [router, user]);

  const switchRole = useCallback(async (_role: UserRole) => {
    return;
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        isLoading,
        isAuthenticated: !!user,
        login,
        logout,
        switchRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

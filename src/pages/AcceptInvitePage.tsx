import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { setAdminMemoryToken } from '../utils/api';
import { AdminBadge, AdminButton, AdminCard, AdminInput } from '../components/admin/AdminUI';

type InviteState = 'loading' | 'valid' | 'accepted' | 'expired' | 'invalid' | 'error' | 'success';

interface InviteDetails {
  name: string;
  email: string;
  role: 'owner' | 'manager' | 'staff';
  expires_at?: string;
}

function readSupabaseHashAccessToken(): string {
  if (typeof window === 'undefined') return '';
  const rawHash = window.location.hash || '';
  if (!rawHash || rawHash.length < 2) return '';
  const params = new URLSearchParams(rawHash.slice(1));
  return params.get('access_token')?.trim() || '';
}

function readInviteQueryToken(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search || '');
  return params.get('token')?.trim() || '';
}

function readHashError(): string {
  if (typeof window === 'undefined') return '';
  const rawHash = window.location.hash || '';
  if (!rawHash || rawHash.length < 2) return '';
  const params = new URLSearchParams(rawHash.slice(1));
  return params.get('error_description')?.trim() || params.get('error')?.trim() || '';
}

export function AcceptInvitePage() {
  const { navigate, showToast, settings } = useStore();
  const storeName = String(settings?.store_name || 'Outfits By KD').trim();

  const [state, setState] = useState<InviteState>('loading');
  const [message, setMessage] = useState('');
  const [invite, setInvite] = useState<InviteDetails | null>(null);
  const [token, setToken] = useState('');
  const [supabaseAccessToken, setSupabaseAccessToken] = useState('');

  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    let active = true;

    async function verifyInvite() {
      const hashErr = readHashError();
      if (hashErr) {
        if (!active) return;
        setState('expired');
        setMessage(hashErr.replace(/\+/g, ' '));
        return;
      }

      const queryToken = readInviteQueryToken();
      const accessToken = readSupabaseHashAccessToken();

      if (accessToken && !queryToken) {
        if (!active) return;
        setSupabaseAccessToken(accessToken);
        // Strip the bearer token from the address bar immediately so it cannot leak via history or referrers.
        try {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        } catch {
          // Ignore history replacement errors
        }
        setState('valid');
        setInvite(null);
        setMessage('Your invitation email link has been verified. Create a password to activate your account.');
        return;
      }

      if (!queryToken) {
        if (!active) return;
        setState('invalid');
        setMessage('This invitation link is missing its security token. Please open the full link from your invitation email.');
        return;
      }

      setToken(queryToken);

      try {
        const res = await fetch(`/api/invitations/verify?token=${encodeURIComponent(queryToken)}`, {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        });
        const data = await res.json().catch(() => ({}));
        if (!active) return;

        if (res.ok && data?.valid && data?.invitation) {
          setInvite({
            name: String(data.invitation.name || ''),
            email: String(data.invitation.email || ''),
            role: (data.invitation.role || 'staff') as 'owner' | 'manager' | 'staff',
            expires_at: data.invitation.expires_at,
          });
          setName(String(data.invitation.name || ''));
          setState('valid');
          return;
        }

        const status = String(data?.status || '');
        const errMsg = String(data?.error || 'This invitation link is no longer valid.');
        if (res.status === 409 || status === 'accepted') {
          setState('accepted');
          setMessage(errMsg);
        } else if (res.status === 410 || status === 'expired') {
          setState('expired');
          setMessage(errMsg);
        } else if (res.status === 503) {
          setState('error');
          setMessage(errMsg);
        } else {
          setState('invalid');
          setMessage(errMsg);
        }
      } catch (err: any) {
        if (!active) return;
        setState('error');
        setMessage(err?.message || 'Could not verify your invitation link right now. Please try again.');
      }
    }

    verifyInvite();
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (password.length < 8) {
      setFormError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, string> = { password };
      if (token) payload.token = token;
      else if (supabaseAccessToken) payload.supabaseAccessToken = supabaseAccessToken;
      if (name.trim()) payload.name = name.trim();

      const res = await fetch('/api/invitations/accept', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        const errMsg = String(data?.error || `Could not accept invitation (${res.status}).`);
        if (res.status === 409) {
          setState('accepted');
          setMessage(errMsg);
          return;
        }
        if (res.status === 410) {
          setState('expired');
          setMessage(errMsg);
          return;
        }
        setFormError(errMsg);
        return;
      }

      if (data?.token) {
        setAdminMemoryToken(String(data.token));
      }
      setState('success');
      showToast('Account activated. Welcome to the team!', 'success');
      window.setTimeout(() => {
        navigate('/admin');
      }, 900);
    } catch (err: any) {
      setFormError(err?.message || 'Unable to activate your account. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="admin-theme min-h-screen bg-[#F7F7F8] text-[#1F2937] flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#1F2937] text-white shadow-xs">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#6B7280]">{storeName}</p>
          <h1 className="text-2xl font-semibold tracking-tight text-[#1F2937]">Team Member Invitation</h1>
        </div>

        <AdminCard className="p-6 sm:p-7 space-y-5">
          {state === 'loading' && (
            <div className="py-8 flex flex-col items-center gap-3 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-[#4B5563]" />
              <p className="text-sm font-medium text-[#1F2937]">Verifying your invitation…</p>
              <p className="text-xs text-[#6B7280]">Checking your secure link status.</p>
            </div>
          )}

          {state === 'valid' && (
            <form onSubmit={handleSubmit} className="space-y-4">
              {invite ? (
                <div className="rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[#6B7280]">Invited email</span>
                    <AdminBadge tone="dark" className="capitalize">
                      {invite.role}
                    </AdminBadge>
                  </div>
                  <p className="text-sm font-medium text-[#1F2937] break-all">{invite.email}</p>
                  {invite.expires_at && (
                    <p className="text-[11px] text-[#6B7280] flex items-center gap-1 pt-0.5">
                      <Clock className="h-3 w-3 shrink-0" />
                      Link expires {new Date(invite.expires_at).toLocaleString()}
                    </p>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] p-3.5 text-xs text-[#4B5563]">
                  {message}
                </div>
              )}

              <AdminInput
                label="Full Name"
                type="text"
                placeholder="Your name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required={Boolean(invite)}
                autoComplete="name"
              />

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-[#374151]">Create Password</span>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    placeholder="Minimum 8 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full min-h-[42px] rounded-lg border border-[#E8E8E8] bg-white pl-3.5 pr-10 py-2 text-sm text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none transition-colors"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#1F2937] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <AdminInput
                label="Confirm Password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="Re-enter your password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />

              {formError && (
                <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 flex items-start gap-2 text-xs text-[#DC2626]">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <AdminButton type="submit" size="lg" className="w-full" disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Activating Account…
                  </>
                ) : (
                  <>
                    <Lock className="h-4 w-4" />
                    Accept Invitation &amp; Sign In
                  </>
                )}
              </AdminButton>
            </form>
          )}

          {state === 'success' && (
            <div className="py-6 flex flex-col items-center text-center space-y-3">
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#ECFDF5] text-[#15803D]">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <h2 className="text-base font-semibold text-[#1F2937]">Welcome to {storeName}</h2>
              <p className="text-xs text-[#6B7280]">Your account is active. Redirecting you to the admin panel…</p>
              <AdminButton size="sm" onClick={() => navigate('/admin')}>
                Go to Admin Panel
              </AdminButton>
            </div>
          )}

          {state === 'accepted' && (
            <div className="py-5 flex flex-col items-center text-center space-y-3">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#ECFDF5] text-[#15803D]">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <h2 className="text-base font-semibold text-[#1F2937]">Already Accepted</h2>
              <p className="text-xs text-[#6B7280] leading-relaxed">
                {message || 'This invitation has already been accepted. Please sign in with your email and password.'}
              </p>
              <AdminButton size="md" className="w-full" onClick={() => navigate('/admin')}>
                Sign In to Admin Panel
              </AdminButton>
            </div>
          )}

          {state === 'expired' && (
            <div className="py-5 flex flex-col items-center text-center space-y-3">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#FEF3C7] text-[#B45309]">
                <Clock className="h-5 w-5" />
              </div>
              <h2 className="text-base font-semibold text-[#1F2937]">Invitation Expired</h2>
              <p className="text-xs text-[#6B7280] leading-relaxed">
                {message || 'This invitation link has expired. Please ask the store owner to resend a new invitation.'}
              </p>
              <AdminButton variant="outline" size="md" className="w-full" onClick={() => navigate('/admin')}>
                Back to Admin Sign In
              </AdminButton>
            </div>
          )}

          {(state === 'invalid' || state === 'error') && (
            <div className="py-5 flex flex-col items-center text-center space-y-3">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#FEF2F2] text-[#DC2626]">
                <AlertCircle className="h-5 w-5" />
              </div>
              <h2 className="text-base font-semibold text-[#1F2937]">
                {state === 'error' ? 'Unable to Verify Link' : 'Invalid Invitation Link'}
              </h2>
              <p className="text-xs text-[#6B7280] leading-relaxed">
                {message || 'This invitation link is invalid or has been revoked. Ask your store owner to send a fresh invite.'}
              </p>
              <div className="flex flex-col sm:flex-row gap-2 w-full pt-1">
                <AdminButton variant="outline" size="md" className="flex-1" onClick={() => navigate('/')}>
                  Return to Store
                </AdminButton>
                <AdminButton size="md" className="flex-1" onClick={() => navigate('/admin')}>
                  Admin Sign In
                </AdminButton>
              </div>
            </div>
          )}
        </AdminCard>

        <p className="text-center text-[11px] text-[#9CA3AF]">
          Having trouble? Ask your store owner to resend your invitation from Settings &rarr; Staff Accounts.
        </p>
      </div>
    </div>
  );
}

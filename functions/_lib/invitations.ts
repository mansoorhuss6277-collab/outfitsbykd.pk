import type { Env } from './types';

export const INVITE_TTL_HOURS = 72;
export const INVITE_TTL_MS = INVITE_TTL_HOURS * 60 * 60 * 1000;

export type InvitationStatus = 'pending' | 'sent' | 'accepted' | 'expired' | 'failed';

export interface StaffInvitationRow {
  id: number;
  staff_id: number | null;
  name: string;
  email: string;
  role: 'owner' | 'manager' | 'staff';
  permissions: string;
  token_hash: string | null;
  status: InvitationStatus;
  delivery_provider: string;
  last_error: string;
  invited_by_email: string;
  attempts: number;
  expires_at: string;
  sent_at: string | null;
  accepted_at: string | null;
  created_at: string;
  updated_at: string;
}

const textEncoder = new TextEncoder();

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generateInviteToken(): string {
  const randomBytes = crypto.getRandomValues(new Uint8Array(32));
  return bytesToBase64Url(randomBytes);
}

export function generateUnusablePasswordPlaceholder(): string {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(36)));
}

export async function hashInviteToken(rawToken: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(rawToken.trim()));
  return bytesToHex(new Uint8Array(digest));
}

export function isInvitationTableMissingError(err: { message?: string; code?: string } | null | undefined): boolean {
  if (!err) return false;
  const msg = String(err.message || '');
  return err.code === '42P01' || /staff_invitations/i.test(msg) && /does not exist|schema cache|not found/i.test(msg);
}

export function computeEffectiveInviteStatus(row: Pick<StaffInvitationRow, 'status' | 'expires_at'>): InvitationStatus {
  if (row.status === 'accepted') return 'accepted';
  if (row.status === 'failed') return 'failed';
  if (row.status === 'expired') return 'expired';
  const expMs = new Date(row.expires_at).getTime();
  if (Number.isFinite(expMs) && expMs < Date.now()) {
    return 'expired';
  }
  return row.status;
}

function isLocalHostname(hostname: string): boolean {
  const h = String(hostname || '').toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0' || h === '[::1]' || h.endsWith('.local');
}

export function resolveInviteOrigin(request: Request, env: Env): string {
  const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const configured = String(env.APP_URL || procEnv?.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        if (!isLocalHostname(parsed.hostname) && parsed.protocol === 'http:') {
          parsed.protocol = 'https:';
        }
        return parsed.origin;
      }
    } catch {
      // fall through to request origin
    }
  }
  const reqOrigin = request.headers.get('origin') || '';
  if (reqOrigin) {
    try {
      const parsed = new URL(reqOrigin);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // fall through
    }
  }
  const reqUrl = new URL(request.url);
  if (!isLocalHostname(reqUrl.hostname) && reqUrl.protocol === 'http:') {
    reqUrl.protocol = 'https:';
  }
  return reqUrl.origin;
}

export function buildAcceptInviteUrl(request: Request, env: Env, rawToken: string): string {
  const origin = resolveInviteOrigin(request, env);
  return `${origin}/admin/accept-invite?token=${encodeURIComponent(rawToken)}`;
}

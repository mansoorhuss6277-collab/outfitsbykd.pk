import { errorJson, json, withErrorHandling } from '../../_lib/http';
import {
  computeEffectiveInviteStatus,
  hashInviteToken,
  isInvitationTableMissingError,
  type StaffInvitationRow,
} from '../../_lib/invitations';
import { getSupabaseAdmin, isSupabaseConfigured } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

export const onRequestGet = withErrorHandling(async (ctx: PagesContext) => {
  if (!isSupabaseConfigured(ctx.env)) {
    return errorJson('Store database is not configured yet.', 503, ctx.request);
  }

  const url = new URL(ctx.request.url);
  const rawToken = String(url.searchParams.get('token') || '').trim();
  if (!rawToken || rawToken.length < 16) {
    return json(
      { valid: false, status: 'invalid', error: 'Invitation link is missing or invalid.' },
      400,
      {},
      ctx.request
    );
  }

  const db = getSupabaseAdmin(ctx.env);
  const tokenHash = await hashInviteToken(rawToken);
  const { data, error } = await db
    .from('staff_invitations')
    .select('id, staff_id, name, email, role, status, expires_at, accepted_at')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (error) {
    if (isInvitationTableMissingError(error)) {
      return errorJson(
        'Invitation system database table is not set up yet. Please run supabase_invitations_migration.sql in Supabase.',
        503,
        ctx.request
      );
    }
    return errorJson(error.message, 500, ctx.request);
  }

  if (!data) {
    return json(
      {
        valid: false,
        status: 'invalid',
        error: 'This invitation link is invalid, has been replaced by a newer invite, or was already accepted.',
      },
      404,
      {},
      ctx.request
    );
  }

  const row = data as Pick<
    StaffInvitationRow,
    'id' | 'staff_id' | 'name' | 'email' | 'role' | 'status' | 'expires_at' | 'accepted_at'
  >;
  const effectiveStatus = computeEffectiveInviteStatus(row);

  if (effectiveStatus === 'accepted') {
    return json(
      {
        valid: false,
        status: 'accepted',
        email: row.email,
        name: row.name,
        role: row.role,
        error: 'This invitation has already been accepted. Please sign in to the Admin Panel.',
      },
      409,
      {},
      ctx.request
    );
  }

  if (effectiveStatus === 'expired') {
    if (row.status !== 'expired') {
      await db
        .from('staff_invitations')
        .update({ status: 'expired', updated_at: new Date().toISOString() })
        .eq('id', row.id);
    }
    return json(
      {
        valid: false,
        status: 'expired',
        email: row.email,
        name: row.name,
        role: row.role,
        expires_at: row.expires_at,
        error: 'This invitation link has expired. Ask the store owner to click Resend Invitation.',
      },
      410,
      {},
      ctx.request
    );
  }

  return json(
    {
      valid: true,
      status: effectiveStatus,
      name: row.name,
      email: row.email,
      role: row.role,
      expires_at: row.expires_at,
    },
    200,
    {},
    ctx.request
  );
});

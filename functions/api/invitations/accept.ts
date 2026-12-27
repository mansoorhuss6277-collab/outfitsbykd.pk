import { hashPassword, recordAudit, signToken } from '../../_lib/auth';
import { buildSetCookie, errorJson, json, readJsonBody, safeJsonParse, withErrorHandling } from '../../_lib/http';
import {
  computeEffectiveInviteStatus,
  hashInviteToken,
  isInvitationTableMissingError,
  type StaffInvitationRow,
} from '../../_lib/invitations';
import { getSupabaseAdmin, isSupabaseConfigured } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  if (!isSupabaseConfigured(ctx.env)) {
    return errorJson('Store database is not configured yet.', 503, ctx.request);
  }

  const body = await readJsonBody<{
    token?: string;
    supabaseAccessToken?: string;
    password?: string;
    name?: string;
  }>(ctx.request);

  const rawToken = String(body.token || '').trim();
  const supaAccessToken = String(body.supabaseAccessToken || '').trim();
  const password = String(body.password || '');
  const overrideName = String(body.name || '').trim();

  if (!rawToken && !supaAccessToken) {
    return errorJson('Invitation token is required.', 400, ctx.request);
  }
  if (password.length < 8) {
    return errorJson('Please choose a password of at least 8 characters.', 400, ctx.request);
  }

  const db = getSupabaseAdmin(ctx.env);
  let invite: StaffInvitationRow | null = null;

  if (rawToken) {
    const tokenHash = await hashInviteToken(rawToken);
    const { data, error } = await db
      .from('staff_invitations')
      .select('*')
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
    invite = (data as StaffInvitationRow) || null;
  } else if (supaAccessToken) {
    const { data: authData, error: authErr } = await db.auth.getUser(supaAccessToken);
    const email = authData?.user?.email?.trim().toLowerCase();
    if (authErr || !email) {
      return errorJson('Supabase invitation link is invalid or expired.', 401, ctx.request);
    }
    const { data, error } = await db
      .from('staff_invitations')
      .select('*')
      .ilike('email', email)
      .maybeSingle();
    if (error && !isInvitationTableMissingError(error)) {
      return errorJson(error.message, 500, ctx.request);
    }
    invite = (data as StaffInvitationRow) || null;
    // Also allow accepting if staff_users row exists without invite row
    if (!invite) {
      const { data: existingStaff } = await db
        .from('staff_users')
        .select('*')
        .ilike('email', email)
        .maybeSingle();
      if (!existingStaff) {
        return errorJson('No team invitation found for this email address.', 404, ctx.request);
      }
      const finalName = overrideName || String(existingStaff.name || email.split('@')[0]);
      const passwordHash = await hashPassword(password);
      await db
        .from('staff_users')
        .update({
          name: finalName,
          password_hash: passwordHash,
          is_active: 1,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existingStaff.id);
      const token = await signToken(ctx.env, {
        sub: existingStaff.id,
        email: existingStaff.email,
        kind: 'staff',
        role: existingStaff.role || 'staff',
      });
      await recordAudit(
        ctx.env,
        {
          id: existingStaff.id,
          email: existingStaff.email,
          name: finalName,
          role: existingStaff.role || 'staff',
          permissions: safeJsonParse<string[]>(existingStaff.permissions, []),
        },
        'accept_staff_invite',
        'staff',
        existingStaff.id,
        'via supabase auth link'
      );
      return json(
        {
          ok: true,
          token,
          staff: {
            id: existingStaff.id,
            email: existingStaff.email,
            name: finalName,
            role: existingStaff.role || 'staff',
            permissions: safeJsonParse<string[]>(existingStaff.permissions, []),
          },
        },
        200,
        { 'Set-Cookie': buildSetCookie('zayr_admin_session', token) },
        ctx.request
      );
    }
  }

  if (!invite) {
    return errorJson(
      'This invitation link is invalid, has been replaced by a newer invite, or was already accepted.',
      404,
      ctx.request
    );
  }

  const effectiveStatus = computeEffectiveInviteStatus(invite);
  if (effectiveStatus === 'accepted') {
    return errorJson('This invitation has already been accepted. Please sign in to the Admin Panel.', 409, ctx.request);
  }
  if (effectiveStatus === 'expired') {
    await db
      .from('staff_invitations')
      .update({ status: 'expired', updated_at: new Date().toISOString() })
      .eq('id', invite.id);
    return errorJson('This invitation link has expired. Ask the store owner to resend the invitation.', 410, ctx.request);
  }

  const nowIso = new Date().toISOString();
  const finalName = overrideName || invite.name;
  const email = invite.email.trim().toLowerCase();
  const passwordHash = await hashPassword(password);
  const permissions = safeJsonParse<string[]>(invite.permissions, invite.role === 'owner' ? ['*'] : []);

  // Upsert or activate the linked staff_users row
  let staffId = invite.staff_id;
  if (staffId) {
    const { data: updatedStaff, error: updErr } = await db
      .from('staff_users')
      .update({
        name: finalName,
        password_hash: passwordHash,
        role: invite.role,
        permissions: JSON.stringify(permissions),
        is_active: 1,
        updated_at: nowIso,
      })
      .eq('id', staffId)
      .select('id, name, email, role, permissions, is_active')
      .maybeSingle();
    if (updErr) return errorJson(updErr.message, 500, ctx.request);
    if (!updatedStaff) staffId = null;
  }

  if (!staffId) {
    const { data: existingByEmail } = await db
      .from('staff_users')
      .select('id')
      .ilike('email', email)
      .maybeSingle();
    if (existingByEmail?.id) {
      staffId = Number(existingByEmail.id);
      const { error: updErr } = await db
        .from('staff_users')
        .update({
          name: finalName,
          password_hash: passwordHash,
          role: invite.role,
          permissions: JSON.stringify(permissions),
          is_active: 1,
          updated_at: nowIso,
        })
        .eq('id', staffId);
      if (updErr) return errorJson(updErr.message, 500, ctx.request);
    } else {
      const { data: insertedStaff, error: insErr } = await db
        .from('staff_users')
        .insert({
          name: finalName,
          email,
          password_hash: passwordHash,
          role: invite.role,
          permissions: JSON.stringify(permissions),
          is_active: 1,
        })
        .select('id')
        .single();
      if (insErr) return errorJson(insErr.message, 500, ctx.request);
      staffId = Number(insertedStaff.id);
    }
  }

  // Mark invitation accepted and invalidate token_hash atomically (single-use)
  const { error: acceptErr } = await db
    .from('staff_invitations')
    .update({
      staff_id: staffId,
      name: finalName,
      status: 'accepted',
      token_hash: null,
      last_error: '',
      accepted_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', invite.id);
  if (acceptErr) return errorJson(acceptErr.message, 500, ctx.request);

  // Best-effort sync with Supabase Auth so user can sign in via either flow
  try {
    const { data: createdAuth, error: createErr } = await db.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name: finalName, role: invite.role },
    });
    if (createErr && supaAccessToken) {
      const { data: userRes } = await db.auth.getUser(supaAccessToken);
      if (userRes?.user?.id) {
        await db.auth.admin.updateUserById(userRes.user.id, { password, email_confirm: true });
      }
    } else if (!createErr && createdAuth?.user?.id) {
      // created cleanly
    }
  } catch {
    // Non-blocking: PBKDF2 hash in staff_users is authoritative for Admin login
  }

  const sessionToken = await signToken(ctx.env, {
    sub: staffId,
    email,
    kind: 'staff',
    role: invite.role,
  });

  await recordAudit(
    ctx.env,
    { id: staffId, email, name: finalName, role: invite.role, permissions },
    'accept_staff_invite',
    'staff',
    staffId,
    rawToken ? 'via invitation link' : 'via supabase auth link'
  );

  return json(
    {
      ok: true,
      token: sessionToken,
      staff: {
        id: staffId,
        email,
        name: finalName,
        role: invite.role,
        permissions,
      },
    },
    200,
    { 'Set-Cookie': buildSetCookie('zayr_admin_session', sessionToken) },
    ctx.request
  );
});

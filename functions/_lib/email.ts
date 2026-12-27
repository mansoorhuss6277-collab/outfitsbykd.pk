import type { Env } from './types';
import { getSupabaseAdmin, isSupabaseConfigured } from './supabase';

export type EmailDeliveryProvider = 'resend' | 'supabase' | 'none';

export interface EmailProviderStatus {
  configured: boolean;
  provider: EmailDeliveryProvider;
  from: string;
  replyTo: string;
  message: string;
}

export interface SendInvitationEmailInput {
  to: string;
  recipientName: string;
  role: 'owner' | 'manager' | 'staff';
  inviterName: string;
  storeName?: string;
  inviteUrl: string;
  expiresAtIso: string;
}

export interface SendEmailResult {
  ok: boolean;
  provider: EmailDeliveryProvider;
  messageId?: string;
  error?: string;
  usedSupabaseLink?: boolean;
}

function readServerEnv(env: Env, key: keyof Env): string {
  const fromEnv = env?.[key];
  if (typeof fromEnv === 'string' && fromEnv.trim()) return fromEnv.trim();
  const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const fromProc = procEnv?.[String(key)];
  if (typeof fromProc === 'string' && fromProc.trim()) return fromProc.trim();
  return '';
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHttpUrl(raw: string): string {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  return '';
}

export function getEmailProviderStatus(env: Env): EmailProviderStatus {
  const resendKey = readServerEnv(env, 'RESEND_API_KEY');
  const from = readServerEnv(env, 'EMAIL_FROM');
  const replyTo = readServerEnv(env, 'EMAIL_REPLY_TO');

  if (resendKey) {
    const effectiveFrom = from || 'Outfits By KD <onboarding@resend.dev>';
    const usingSandboxSender = effectiveFrom.toLowerCase().includes('onboarding@resend.dev');
    return {
      configured: true,
      provider: 'resend',
      from: effectiveFrom,
      replyTo,
      message: usingSandboxSender
        ? 'Connected via Resend sandbox sender (onboarding@resend.dev). Set EMAIL_FROM with a verified domain to email any team member.'
        : `Connected via Resend (${effectiveFrom}).`,
    };
  }

  if (isSupabaseConfigured(env)) {
    return {
      configured: true,
      provider: 'supabase',
      from: 'Supabase Auth Mailer',
      replyTo,
      message:
        'RESEND_API_KEY is not set — falling back to Supabase Auth email invites (strict rate limit and default template unless custom SMTP is configured in Supabase).',
    };
  }

  return {
    configured: false,
    provider: 'none',
    from: '',
    replyTo,
    message:
      'No email provider is configured yet. Add RESEND_API_KEY and EMAIL_FROM in server secrets to deliver invitation emails.',
  };
}

function formatRoleLabel(role: 'owner' | 'manager' | 'staff'): string {
  if (role === 'owner') return 'Owner';
  if (role === 'manager') return 'Manager';
  return 'Staff';
}

function buildInvitationEmailContent(input: SendInvitationEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const storeName = (input.storeName || 'Outfits By KD').trim();
  const safeStore = escapeHtml(storeName);
  const safeName = escapeHtml(input.recipientName || 'Team Member');
  const safeInviter = escapeHtml(input.inviterName || 'Store Owner');
  const roleLabel = formatRoleLabel(input.role);
  const safeRole = escapeHtml(roleLabel);
  const safeUrl = escapeHtml(sanitizeHttpUrl(input.inviteUrl));
  const expiresFormatted = new Date(input.expiresAtIso).toLocaleString('en-PK', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const safeExpires = escapeHtml(expiresFormatted);

  const subject = `You're invited to join ${storeName} Admin as ${roleLabel}`;

  const text = [
    `Assalam-o-Alaikum ${input.recipientName || 'Team Member'},`,
    '',
    `${input.inviterName || 'The store owner'} has invited you to join the ${storeName} admin team with the role of ${roleLabel}.`,
    '',
    `Accept your invitation and set your password using this secure link:`,
    input.inviteUrl,
    '',
    `This invitation link is single-use and expires on ${expiresFormatted}.`,
    '',
    `If you were not expecting this invitation, you can safely ignore this email.`,
    '',
    `— ${storeName}`,
  ].join('\n');

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F7F7F8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1F2937;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F7F7F8;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:540px;background-color:#FFFFFF;border:1px solid #E8E8E8;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:28px 32px 20px 32px;border-bottom:1px solid #E8E8E8;">
                <p style="margin:0;font-size:11px;font-weight:600;letter-spacing:0.2em;text-transform:uppercase;color:#6B7280;">${safeStore}</p>
                <h1 style="margin:8px 0 0 0;font-size:22px;line-height:1.3;font-weight:600;color:#1F2937;">You're invited to the team</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:24px 32px 28px 32px;">
                <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#1F2937;">
                  Assalam-o-Alaikum <strong>${safeName}</strong>,
                </p>
                <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;color:#4B5563;">
                  <strong>${safeInviter}</strong> has invited you to join the <strong>${safeStore}</strong> store administration panel as a <strong>${safeRole}</strong>.
                </p>
                <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0;">
                  <tr>
                    <td align="center" bgcolor="#1F2937" style="border-radius:8px;">
                      <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 26px;font-size:13px;font-weight:600;letter-spacing:0.04em;color:#FFFFFF;text-decoration:none;border-radius:8px;">
                        Accept Invitation
                      </a>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 8px 0;font-size:12px;line-height:1.5;color:#6B7280;">
                  Or copy and paste this link into your browser:
                </p>
                <p style="margin:0 0 18px 0;padding:10px 12px;background-color:#F7F7F8;border:1px solid #E8E8E8;border-radius:8px;font-size:11px;line-height:1.5;word-break:break-all;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;color:#374151;">
                  <a href="${safeUrl}" style="color:#1F2937;text-decoration:none;">${safeUrl}</a>
                </p>
                <p style="margin:0;font-size:12px;line-height:1.6;color:#6B7280;">
                  This secure link is single-use and expires on <strong>${safeExpires}</strong>.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px;background-color:#F7F7F8;border-top:1px solid #E8E8E8;">
                <p style="margin:0;font-size:11px;line-height:1.5;color:#6B7280;">
                  If you were not expecting this invitation from ${safeStore}, you can safely ignore this email.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, html, text };
}

function formatResendError(status: number, bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText);
    const msg = String(parsed?.message || parsed?.error?.message || parsed?.name || '').trim();
    if (msg) {
      if (/verify a domain|testing emails/i.test(msg)) {
        return `Resend domain not verified: ${msg} Set EMAIL_FROM using a verified domain in Resend.`;
      }
      if (/api key|unauthorized|invalid/i.test(msg) || status === 401 || status === 403) {
        return `Resend authentication failed: ${msg}`;
      }
      return `Resend error (${status}): ${msg}`;
    }
  } catch {
    // non-JSON response
  }
  return `Resend rejected the email request (HTTP ${status}).`;
}

export async function sendMemberInvitationEmail(
  env: Env,
  input: SendInvitationEmailInput
): Promise<SendEmailResult> {
  const safeUrl = sanitizeHttpUrl(input.inviteUrl);
  if (!safeUrl) {
    return { ok: false, provider: 'none', error: 'Invalid invitation URL generated.' };
  }

  const resendKey = readServerEnv(env, 'RESEND_API_KEY');
  const from = readServerEnv(env, 'EMAIL_FROM') || 'Outfits By KD <onboarding@resend.dev>';
  const replyTo = readServerEnv(env, 'EMAIL_REPLY_TO');

  if (resendKey) {
    const content = buildInvitationEmailContent({ ...input, inviteUrl: safeUrl });
    try {
      const payload: Record<string, unknown> = {
        from,
        to: [input.to],
        subject: content.subject,
        html: content.html,
        text: content.text,
      };
      if (replyTo && replyTo.includes('@')) {
        payload.reply_to = replyTo;
      }

      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const bodyText = await resp.text();
      if (!resp.ok) {
        return {
          ok: false,
          provider: 'resend',
          error: formatResendError(resp.status, bodyText),
        };
      }

      let messageId = '';
      try {
        const parsed = JSON.parse(bodyText);
        messageId = typeof parsed?.id === 'string' ? parsed.id : '';
      } catch {
        // ignore parse issue on 2xx
      }

      return { ok: true, provider: 'resend', messageId };
    } catch (err: any) {
      return {
        ok: false,
        provider: 'resend',
        error: `Failed to reach Resend API: ${err?.message || 'network error'}`,
      };
    }
  }

  // Fallback: Supabase Auth inviteUserByEmail (works only if Supabase Auth SMTP is healthy / within rate limit)
  if (isSupabaseConfigured(env)) {
    try {
      const db = getSupabaseAdmin(env);
      const { data, error } = await db.auth.admin.inviteUserByEmail(input.to, {
        redirectTo: safeUrl,
        data: {
          name: input.recipientName,
          role: input.role,
          store_name: input.storeName || 'Outfits By KD',
        },
      });
      if (error) {
        const msg = String(error.message || 'Supabase email invite failed.');
        if (/already been registered|already exists/i.test(msg)) {
          return {
            ok: false,
            provider: 'supabase',
            error:
              'This email already exists in Supabase Auth, so Supabase cannot send a new invite email. Configure RESEND_API_KEY and EMAIL_FROM to send custom Outfits By KD invitation links to any email.',
          };
        }
        if (/rate limit|over_email_send_rate_limit/i.test(msg)) {
          return {
            ok: false,
            provider: 'supabase',
            error:
              'Supabase default email rate limit exceeded. Configure RESEND_API_KEY and EMAIL_FROM (or custom SMTP in Supabase Auth) for reliable delivery.',
          };
        }
        return {
          ok: false,
          provider: 'supabase',
          error: `Supabase Auth invite failed: ${msg}`,
        };
      }
      return {
        ok: true,
        provider: 'supabase',
        messageId: data?.user?.id || undefined,
        usedSupabaseLink: true,
      };
    } catch (err: any) {
      return {
        ok: false,
        provider: 'supabase',
        error: `Supabase Auth invite error: ${err?.message || 'unexpected error'}`,
      };
    }
  }

  return {
    ok: false,
    provider: 'none',
    error:
      'No email provider is configured. Add RESEND_API_KEY and EMAIL_FROM in your server secrets (Cloudflare Workers / .env) and try Resend Invitation.',
  };
}

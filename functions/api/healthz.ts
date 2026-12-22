import { json, withErrorHandling } from '../_lib/http';
import { resolveSupabaseServiceRoleKey, resolveSupabaseUrl } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';

export const onRequest = withErrorHandling(async (ctx: PagesContext) => {
  return json({
    ok: true,
    runtime: 'node-express',
    databaseUrlReady: Boolean(resolveSupabaseUrl(ctx.env)),
    databaseKeyReady: Boolean(resolveSupabaseServiceRoleKey(ctx.env)),
  });
});

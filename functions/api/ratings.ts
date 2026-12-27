import { attachCustomer } from '../_lib/auth';
import { errorJson, json, readJsonBody, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';

function sanitizeProductKey(raw: string): string {
  return String(raw || '').trim().slice(0, 180);
}

function sanitizeVoterId(raw: string): string {
  return String(raw || '').trim().slice(0, 120);
}

function buildRatingMarker(productKey: string, voterId: string): string {
  return `[rating:${productKey}|${voterId}]`;
}

function isRatingRowForKey(row: any, productKey: string): boolean {
  const title = String(row?.title || '');
  return title.startsWith(`[rating:${productKey}|`);
}

function extractVoterIdFromTitle(title: string): string {
  const match = title.match(/^\[rating:[^|]+\|([^\]]+)\]$/);
  return match ? match[1] : '';
}

async function computeAggregate(
  db: ReturnType<typeof getSupabaseAdmin>,
  productKey: string,
  productId: number | null,
  voterId: string
) {
  let query = db
    .from('reviews')
    .select('id, product_id, customer_id, title, rating, body, status')
    .eq('status', 'approved');

  if (productId && productId > 0) {
    query = query.or(`product_id.eq.${productId},title.like.[rating:${productKey}|%]`);
  } else {
    query = query.like('title', `[rating:${productKey}|%]`);
  }

  const { data, error } = await query;
  if (error || !Array.isArray(data)) {
    return { average: 0, count: 0, userRating: null };
  }

  const latestByVoter = new Map<string, number>();
  let fullReviewIdx = 0;

  for (const row of data) {
    const ratingVal = Number(row?.rating || 0);
    if (!Number.isFinite(ratingVal) || ratingVal < 1 || ratingVal > 5) continue;
    const rTitle = String(row?.title || '');
    if (isRatingRowForKey(row, productKey)) {
      const vId = extractVoterIdFromTitle(rTitle);
      if (vId) latestByVoter.set(vId, Math.round(ratingVal));
    } else if (productId && Number(row?.product_id) === productId) {
      // Include genuine written customer reviews tied to this DB product
      const reviewerKey = row?.customer_id ? `cust:${row.customer_id}` : `rev:${row?.id ?? fullReviewIdx++}`;
      if (!latestByVoter.has(reviewerKey)) {
        latestByVoter.set(reviewerKey, Math.round(ratingVal));
      }
    }
  }

  const values = Array.from(latestByVoter.values());
  const count = values.length;
  const average = count > 0 ? Math.round((values.reduce((a, b) => a + b, 0) / count) * 10) / 10 : 0;
  const userRating = voterId && latestByVoter.has(voterId) ? latestByVoter.get(voterId)! : null;
  return { average, count, userRating };
}

export const onRequestGet = withErrorHandling(async (ctx: PagesContext) => {
  const url = new URL(ctx.request.url);
  const productKey = sanitizeProductKey(url.searchParams.get('product_key') || '');
  const voterId = sanitizeVoterId(url.searchParams.get('voter_id') || '');
  const rawPid = Number(url.searchParams.get('product_id') || 0);
  const productId = Number.isFinite(rawPid) && rawPid > 0 ? rawPid : null;

  if (!productKey) {
    return errorJson('product_key is required.', 400, ctx.request);
  }
  if (!isSupabaseConfigured(ctx.env)) {
    return json({ ok: true, average: 0, count: 0, userRating: null, localOnly: true }, 200, {}, ctx.request);
  }

  const db = getSupabaseAdmin(ctx.env);
  const stats = await computeAggregate(db, productKey, productId, voterId);
  return json({ ok: true, ...stats }, 200, {}, ctx.request);
});

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<any>(ctx.request);
  const productKey = sanitizeProductKey(body?.product_key || '');
  const rawPid = Number(body?.product_id || 0);
  const productId = Number.isFinite(rawPid) && rawPid > 0 ? rawPid : null;
  const rawRating = Number(body?.rating || 0);
  const rating = Math.round(rawRating);

  if (!productKey || !Number.isFinite(rawRating) || rating < 1 || rating > 5) {
    return errorJson('Valid product_key and rating (1-5) are required.', 400, ctx.request);
  }

  const customer = await attachCustomer(ctx.request, ctx.env).catch(() => null);
  const clientVoterId = sanitizeVoterId(body?.voter_id || '');
  const voterId = customer?.id ? `cust:${customer.id}` : clientVoterId;

  if (!voterId) {
    return errorJson('voter_id is required.', 400, ctx.request);
  }

  if (!isSupabaseConfigured(ctx.env)) {
    return json({ ok: true, average: 0, count: 0, userRating: rating, localOnly: true }, 200, {}, ctx.request);
  }

  const db = getSupabaseAdmin(ctx.env);
  const marker = buildRatingMarker(productKey, voterId);
  const nowIso = new Date().toISOString();

  // Upsert: one rating per customer/voter per product
  const { data: existing } = await db
    .from('reviews')
    .select('id')
    .eq('title', marker)
    .maybeSingle();

  if (existing?.id) {
    await db
      .from('reviews')
      .update({
        rating,
        updated_at: nowIso,
      })
      .eq('id', existing.id);
  } else {
    await db.from('reviews').insert({
      product_id: productId ?? 0,
      customer_id: customer?.id ?? null,
      author_name: customer?.name || 'Customer',
      rating,
      title: marker,
      body: '',
      photos: '[]',
      status: 'approved',
      verified_purchase: 0,
      created_at: nowIso,
      updated_at: nowIso,
    });
  }

  const stats = await computeAggregate(db, productKey, productId, voterId);
  return json({ ok: true, ...stats, userRating: stats.userRating ?? rating }, 200, {}, ctx.request);
});

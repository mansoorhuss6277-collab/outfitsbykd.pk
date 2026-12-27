import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Star } from 'lucide-react';
import { apiFetch } from '../../utils/api';

const VOTER_ID_KEY = 'obkd_voter_id_v1';
const RATINGS_STORE_KEY = 'obkd_product_ratings_v1';
const RATINGS_EVENT_NAME = 'obkd:ratings-updated';

type RatingsMap = Record<string, Record<string, number>>;

interface ServerRatingsPayload {
  ok?: boolean;
  average?: number;
  count?: number;
  userRating?: number | null;
}

export interface ProductStarRatingProps {
  /** Stable unique product key (e.g. "product:123", "dress:kd-charcoal-tunic", "shoe:kd-shoe-1"). */
  productKey: string;
  /** Optional logged-in customer ID so one customer gets one rating per product. */
  customerId?: number | string | null;
  /** Optional numeric DB product ID for best-effort backend sync. */
  numericProductId?: number | null;
  className?: string;
}

function getOrCreateVoterId(customerId?: number | string | null): string {
  if (customerId !== null && customerId !== undefined && String(customerId).trim() !== '') {
    return `cust:${String(customerId).trim()}`;
  }
  try {
    const existing = window.localStorage.getItem(VOTER_ID_KEY);
    if (existing && existing.trim()) return existing.trim();
    const generated = `guest:${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(VOTER_ID_KEY, generated);
    return generated;
  } catch {
    return 'guest:session';
  }
}

function readLocalRatingsMap(): RatingsMap {
  try {
    const raw = window.localStorage.getItem(RATINGS_STORE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as RatingsMap;
  } catch {
    return {};
  }
}

function writeLocalRatingsMap(map: RatingsMap): void {
  try {
    window.localStorage.setItem(RATINGS_STORE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function computeLocalStats(productKey: string, voterId: string) {
  const map = readLocalRatingsMap();
  const bucket = map[productKey];
  if (!bucket || typeof bucket !== 'object') {
    return { average: 0, count: 0, userRating: 0 };
  }
  const values: number[] = [];
  for (const val of Object.values(bucket)) {
    const n = Number(val);
    if (Number.isFinite(n) && n >= 1 && n <= 5) values.push(Math.round(n));
  }
  const userRaw = Number(bucket[voterId] || 0);
  const userRating = Number.isFinite(userRaw) && userRaw >= 1 && userRaw <= 5 ? Math.round(userRaw) : 0;
  if (values.length === 0) return { average: 0, count: 0, userRating: 0 };
  const sum = values.reduce((acc, v) => acc + v, 0);
  return {
    average: Math.round((sum / values.length) * 10) / 10,
    count: values.length,
    userRating,
  };
}

/**
 * Interactive 1–5 star rating control shown directly under the price in every
 * product detail view. Enforces one rating per customer/browser per product
 * (customers can change their rating anytime), updates immediately, persists
 * across reloads via localStorage, and syncs best-effort with /api/ratings.
 * Never fabricates ratings: displays "No ratings yet" when empty.
 */
export function ProductStarRating({
  productKey,
  customerId = null,
  numericProductId = null,
  className = '',
}: ProductStarRatingProps) {
  const voterId = useMemo(() => getOrCreateVoterId(customerId), [customerId]);
  const [hovered, setHovered] = useState<number>(0);
  const [stats, setStats] = useState<{ average: number; count: number; userRating: number }>(() =>
    computeLocalStats(productKey, voterId)
  );

  // Sync whenever productKey/voterId changes or another instance updates the same product
  useEffect(() => {
    setStats(computeLocalStats(productKey, voterId));

    let cancelled = false;
    const params = new URLSearchParams({
      product_key: productKey,
      voter_id: voterId,
    });
    if (numericProductId && numericProductId > 0) {
      params.set('product_id', String(numericProductId));
    }

    apiFetch<ServerRatingsPayload>(`/api/ratings?${params.toString()}`)
      .then((res) => {
        if (cancelled || !res || res.ok !== true) return;
        const serverCount = Number(res.count || 0);
        const serverAvg = Number(res.average || 0);
        const serverUser = res.userRating ? Math.round(Number(res.userRating)) : 0;
        const local = computeLocalStats(productKey, voterId);
        // Merge safely without losing an offline/local rating when DB is unconfigured
        if (serverCount > 0 || serverUser > 0) {
          setStats({
            average: serverCount > 0 ? Math.round(serverAvg * 10) / 10 : local.average,
            count: Math.max(serverCount, local.count),
            userRating: serverUser || local.userRating,
          });
        }
      })
      .catch(() => {
        // Preview/offline environments stay on real local ratings without errors
      });

    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ productKey?: string }>).detail;
      if (!detail?.productKey || detail.productKey === productKey) {
        setStats(computeLocalStats(productKey, voterId));
      }
    };
    window.addEventListener(RATINGS_EVENT_NAME, onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(RATINGS_EVENT_NAME, onUpdated);
    };
  }, [productKey, voterId, numericProductId]);

  const handleRate = useCallback(
    (star: number) => {
      const cleanStar = Math.min(5, Math.max(1, Math.round(star)));
      const map = readLocalRatingsMap();
      const bucket = map[productKey] && typeof map[productKey] === 'object' ? { ...map[productKey] } : {};
      bucket[voterId] = cleanStar;
      map[productKey] = bucket;
      writeLocalRatingsMap(map);

      const nextLocal = computeLocalStats(productKey, voterId);
      setStats(nextLocal);
      window.dispatchEvent(new CustomEvent(RATINGS_EVENT_NAME, { detail: { productKey } }));

      // Best-effort backend sync
      apiFetch<ServerRatingsPayload>('/api/ratings', {
        method: 'POST',
        body: JSON.stringify({
          product_key: productKey,
          product_id: numericProductId && numericProductId > 0 ? numericProductId : null,
          voter_id: voterId,
          rating: cleanStar,
        }),
      })
        .then((res) => {
          if (!res || res.ok !== true) return;
          const serverCount = Number(res.count || 0);
          const serverAvg = Number(res.average || 0);
          if (serverCount > 0) {
            setStats((prev) => ({
              average: Math.round(serverAvg * 10) / 10,
              count: serverCount,
              userRating: res.userRating ? Math.round(Number(res.userRating)) : prev.userRating,
            }));
          }
        })
        .catch(() => {
          // Local persistence already updated immediately
        });
    },
    [productKey, voterId, numericProductId]
  );

  const filledTarget = hovered || (stats.userRating > 0 ? stats.userRating : Math.round(stats.average));

  return (
    <div
      className={`flex flex-wrap items-center gap-2 text-xs text-[#6B7280] ${className}`}
      onMouseLeave={() => setHovered(0)}
    >
      <div
        className="inline-flex items-center gap-0.5"
        role="radiogroup"
        aria-label="Rate this product"
      >
        {[1, 2, 3, 4, 5].map((star) => {
          const isFilled = star <= filledTarget;
          return (
            <button
              key={star}
              type="button"
              role="radio"
              aria-checked={stats.userRating === star}
              aria-label={`Rate ${star} out of 5 stars`}
              onMouseEnter={() => setHovered(star)}
              onFocus={() => setHovered(star)}
              onBlur={() => setHovered(0)}
              onClick={() => handleRate(star)}
              className="p-0.5 rounded transition-transform hover:scale-110 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1F2937] cursor-pointer"
            >
              <Star
                className={`h-4 w-4 transition-colors ${
                  isFilled ? 'fill-[#F59E0B] text-[#F59E0B]' : 'fill-transparent text-[#D1D5DB]'
                }`}
                strokeWidth={1.7}
              />
            </button>
          );
        })}
      </div>

      {stats.count > 0 ? (
        <span className="inline-flex items-center gap-1 tabular-nums">
          <span className="font-semibold text-[#1F2937]">{stats.average.toFixed(1)}</span>
          <span className="text-[#6B7280]">({stats.count})</span>
        </span>
      ) : (
        <span className="text-[#6B7280]">No ratings yet</span>
      )}
    </div>
  );
}

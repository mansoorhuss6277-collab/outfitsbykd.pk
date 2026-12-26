import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, MessageCircle, RotateCcw, Truck } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { apiFetch } from '../utils/api';
import { APP_BUILD_ID, CACHE_TTL_MS, HOME_CACHE_STORAGE_KEY } from '../utils/buildSync';
import { hexToRgba, normalizeHeroConfig, resolveHeroBannerSources } from '../utils/themeDefaults';
import { getReturnDays } from '../utils/returnPolicy';
import { buildImageSrcSet, optimizeImageUrl } from '../utils/imageOptimize';
import { Button, ProductCard, ProductCardSkeleton, ProductImage, RatingStars, Skeleton, Tabs, isBagKeyword, isFootwearImageUrl, isFootwearKeyword, resolveCleanProductImageUrl } from '../components/ui/DesignSystem';
import { CollectionShowcase } from '../components/storefront/CollectionShowcase';
import { ShoeShowcase3D } from '../components/showcase/ShoeShowcase3D';
import { RotateCardsShowcase } from '../components/showcase/RotateCardsShowcase';
import type { BlogPost, HeroSlide, HomepageSection, Product, Review } from '../types/store';

function RevealSection({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={className}>{children}</div>;
}

function CountdownClock({ targetIso }: { targetIso: string }) {
  const [remaining, setRemaining] = useState({ d: 2, h: 14, m: 30, s: 0 });

  useEffect(() => {
    const update = () => {
      const diff = Math.max(0, new Date(targetIso).getTime() - Date.now());
      const d = Math.floor(diff / (1000 * 60 * 60 * 24));
      const h = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const m = Math.floor((diff / (1000 * 60)) % 60);
      const s = Math.floor((diff / 1000) % 60);
      setRemaining({ d, h, m, s });
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [targetIso]);

  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <div className="inline-flex items-center gap-2.5 font-mono tabular-nums text-sm">
      {[
        { label: 'Days', val: pad(remaining.d) },
        { label: 'Hrs', val: pad(remaining.h) },
        { label: 'Min', val: pad(remaining.m) },
        { label: 'Sec', val: pad(remaining.s) },
      ].map((unit) => (
        <div key={unit.label} className="flex flex-col items-center rounded-lg border border-[#E8E8E8] bg-white px-3 py-2 min-w-[54px] shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <span className="text-lg font-semibold text-[#1F2937]">{unit.val}</span>
          <span className="text-[10px] uppercase tracking-wider text-[#6B7280]">{unit.label}</span>
        </div>
      ))}
    </div>
  );
}

const HEADING_SIZE_CLASS: Record<HeroSlide['fontSize'], string> = {
  sm: 'text-[clamp(1.65rem,3.3vw,2.75rem)]',
  md: 'text-[clamp(1.9rem,4.1vw,3.4rem)]',
  lg: 'text-[clamp(2.1rem,5vw,4.25rem)]',
  xl: 'text-[clamp(2.35rem,5.8vw,4.9rem)]',
};

function HeroBannerSlider({ section, navigate }: { section: HomepageSection; navigate: (to: string) => void }) {
  const { slides, slider } = normalizeHeroConfig(section);
  const visibleSlides = slides.filter((s) => s.visible !== false);
  const activeSlides = visibleSlides.length > 0 ? visibleSlides : slides;
  const [slideState, setSlideState] = useState<{
    index: number;
    prevIndex: number | null;
    dir: 'next' | 'prev';
    animId: number;
  }>({ index: 0, prevIndex: null, dir: 'next', animId: 0 });
  const touchStartX = useRef<number | null>(null);
  const clearTimerRef = useRef<number | null>(null);

  const slideIdx = slideState.index < activeSlides.length ? slideState.index : 0;

  // Preload all visible slide banner images so sliding never reveals a blank frame
  useEffect(() => {
    if (typeof window === 'undefined' || activeSlides.length <= 1) return;
    const isMobile = window.innerWidth < 768;
    activeSlides.slice(1).forEach((slide) => {
      const { displayDesktop, displayMobile } = resolveHeroBannerSources(slide);
      const src = isMobile ? displayMobile : displayDesktop;
      if (!src) return;
      const img = new Image();
      img.decoding = 'async';
      img.src = optimizeImageUrl(src, isMobile ? 768 : 1440);
    });
  }, [activeSlides]);

  useEffect(() => {
    return () => {
      if (clearTimerRef.current !== null) {
        window.clearTimeout(clearTimerRef.current);
      }
    };
  }, []);

  const goToSlide = (targetIdx: number, dir: 'next' | 'prev') => {
    if (activeSlides.length <= 1) return;
    const total = activeSlides.length;
    const normalized = ((targetIdx % total) + total) % total;
    setSlideState((prev) => {
      const curr = prev.index < total ? prev.index : 0;
      if (normalized === curr) return prev;
      return {
        index: normalized,
        prevIndex: curr,
        dir,
        animId: prev.animId + 1,
      };
    });
    if (clearTimerRef.current !== null) {
      window.clearTimeout(clearTimerRef.current);
    }
    clearTimerRef.current = window.setTimeout(() => {
      setSlideState((prev) => (prev.prevIndex !== null ? { ...prev, prevIndex: null } : prev));
      clearTimerRef.current = null;
    }, 740);
  };

  useEffect(() => {
    if (!slider.autoplay || activeSlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setSlideState((prev) => {
        const total = activeSlides.length;
        const curr = prev.index < total ? prev.index : 0;
        const next = (curr + 1) % total;
        return { index: next, prevIndex: curr, dir: 'next', animId: prev.animId + 1 };
      });
      if (clearTimerRef.current !== null) {
        window.clearTimeout(clearTimerRef.current);
      }
      clearTimerRef.current = window.setTimeout(() => {
        setSlideState((prev) => (prev.prevIndex !== null ? { ...prev, prevIndex: null } : prev));
        clearTimerRef.current = null;
      }, 740);
    }, Math.max(2500, slider.speedMs));
    return () => window.clearInterval(timer);
  }, [slider.autoplay, slider.speedMs, activeSlides.length]);

  const current = activeSlides[slideIdx] || activeSlides[0];
  if (!current) return null;

  const isTransitioning =
    slideState.prevIndex !== null &&
    slideState.prevIndex < activeSlides.length &&
    slideState.prevIndex !== slideIdx;

  const renderSlide = (slide: HeroSlide, role: 'static' | 'enter' | 'exit', isFirstInitial: boolean) => {
    const verticalClass =
      slide.verticalAlign === 'top'
        ? 'items-start pt-14 sm:pt-20 pb-10'
        : slide.verticalAlign === 'middle'
        ? 'items-center py-12'
        : 'items-end pt-12 pb-8 md:pb-[52px]';

    const { displayDesktop, displayMobile } = resolveHeroBannerSources(slide);
    const rawText = (slide.textColor || '').trim().toLowerCase();
    const isDefaultOrWhite =
      !rawText ||
      rawText === '#fff' ||
      rawText === '#ffffff' ||
      rawText === '#f2efe9' ||
      rawText === '#faf9f6' ||
      rawText === '#f7f7f8' ||
      rawText === '#1f2937';
    const effectiveTextColor = isDefaultOrWhite ? '#EAE7E1' : slide.textColor;

    const animClass =
      role === 'enter'
        ? slideState.dir === 'next'
          ? 'hero-slide-in-right'
          : 'hero-slide-in-left'
        : role === 'exit'
        ? slideState.dir === 'next'
          ? 'hero-slide-out-left'
          : 'hero-slide-out-right'
        : '';

    const zClass = role === 'enter' ? 'z-10' : role === 'exit' ? 'z-[2]' : 'z-[1]';
    const positionClass = role === 'static' && !isTransitioning ? 'relative w-full h-full' : 'absolute inset-0 w-full h-full';

    return (
      <div
        key={`${role}-${slide.id}-${role === 'static' ? 'rest' : slideState.animId}`}
        aria-hidden={role === 'exit'}
        className={`${positionClass} ${zClass} ${animClass} flex ${verticalClass} min-h-[var(--hero-h-mobile)] md:min-h-[var(--hero-h-tablet)] lg:min-h-[var(--hero-h-desktop)] overflow-hidden`}
      >
        {/* Desktop / PC hero image */}
        {displayDesktop ? (
          <img
            src={optimizeImageUrl(displayDesktop, 1440)}
            srcSet={buildImageSrcSet(displayDesktop, [640, 1024, 1376])}
            sizes="100vw"
            width={1376}
            height={768}
            alt={slide.heading || section.title}
            loading={isFirstInitial ? 'eager' : 'lazy'}
            decoding={isFirstInitial ? 'sync' : 'async'}
            fetchPriority={isFirstInitial ? 'high' : 'auto'}
            referrerPolicy="no-referrer"
            style={slide.fit === 'cover' ? { objectPosition: `${slide.focalX}% ${slide.focalY}%` } : undefined}
            className={`hidden md:block absolute inset-0 h-full w-full ${role === 'static' ? 'hero-slow-zoom ' : ''}${
              slide.fit === 'contain' ? 'object-contain bg-[#F7F7F8]' : 'object-cover'
            }`}
          />
        ) : (
          <div
            className="hidden md:block absolute inset-0 h-full w-full bg-gradient-to-br from-white via-[#F7F7F8] to-[#EFEFF1]"
            aria-hidden="true"
          />
        )}

        {/* Mobile hero image */}
        {displayMobile ? (
          <img
            src={optimizeImageUrl(displayMobile, 640)}
            srcSet={buildImageSrcSet(displayMobile, [640, 1024, 1376])}
            sizes="100vw"
            width={640}
            height={853}
            alt={slide.heading || section.title}
            loading={isFirstInitial ? 'eager' : 'lazy'}
            decoding={isFirstInitial ? 'sync' : 'async'}
            fetchPriority={isFirstInitial ? 'high' : 'auto'}
            referrerPolicy="no-referrer"
            style={
              slide.fit === 'cover'
                ? { objectPosition: `${slide.mobileFocalX ?? slide.focalX}% ${slide.mobileFocalY ?? slide.focalY}%` }
                : undefined
            }
            className={`block md:hidden absolute inset-0 h-full w-full ${role === 'static' ? 'hero-slow-zoom ' : ''}${
              slide.fit === 'contain' ? 'object-contain bg-[#F7F7F8]' : 'object-cover'
            }`}
          />
        ) : (
          <div
            className="block md:hidden absolute inset-0 h-full w-full bg-gradient-to-br from-white via-[#F7F7F8] to-[#EFEFF1]"
            aria-hidden="true"
          />
        )}

        {/* Optional Overlay Tint */}
        {slide.overlayOpacity > 0 && (
          <div
            className="pointer-events-none absolute inset-0 z-[5]"
            style={{ backgroundColor: hexToRgba(slide.overlayColor || '#000000', slide.overlayOpacity) }}
            aria-hidden="true"
          />
        )}

        {/* Slide Content */}
        <div className="relative z-10 mx-auto w-full max-w-[1440px] px-4 md:px-[24px] lg:px-12">
          <div
            className="flex flex-col items-start text-left gap-4 sm:gap-5 max-w-2xl mr-auto ml-0"
            style={{ color: effectiveTextColor }}
          >
            <h1
              className={`${HEADING_SIZE_CLASS[slide.fontSize || 'lg']} font-semibold leading-[1.08] tracking-tight [text-wrap:balance]`}
              style={{
                color: effectiveTextColor,
                textShadow: isDefaultOrWhite ? '0 1px 10px rgba(0, 0, 0, 0.28)' : 'none',
              }}
            >
              {slide.heading}
            </h1>
            {slide.buttonText && (
              <div className="flex flex-wrap items-center justify-start pt-1">
                <button
                  type="button"
                  onClick={() => navigate(slide.buttonLink || '/collections/all')}
                  className="inline-flex items-center gap-2.5 rounded-lg border border-[#1F2937] bg-[#1F2937] px-7 py-3.5 text-xs font-semibold uppercase tracking-[0.14em] text-white hover:bg-[#374151] hover:border-[#374151] shadow-sm transition-colors duration-200 cursor-pointer"
                >
                  <span>{slide.buttonText}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const prevSlide = isTransitioning && slideState.prevIndex !== null ? activeSlides[slideState.prevIndex] : null;

  return (
    <section
      style={
        {
          ['--hero-h-mobile' as any]: `${slider.heightMobileVh}svh`,
          ['--hero-h-tablet' as any]: `${slider.heightTabletVh}svh`,
          ['--hero-h-desktop' as any]: `${slider.heightDesktopVh}svh`,
        } as React.CSSProperties
      }
      className="relative w-full overflow-hidden bg-[#F7F7F8] min-h-[var(--hero-h-mobile)] md:min-h-[var(--hero-h-tablet)] lg:min-h-[var(--hero-h-desktop)] select-none border-b border-[#E8E8E8]"
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null || activeSlides.length <= 1) return;
        const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
        const delta = endX - touchStartX.current;
        touchStartX.current = null;
        if (Math.abs(delta) > 40) {
          goToSlide(delta < 0 ? slideIdx + 1 : slideIdx - 1, delta < 0 ? 'next' : 'prev');
        }
      }}
    >
      {prevSlide && renderSlide(prevSlide, 'exit', false)}
      {renderSlide(current, isTransitioning ? 'enter' : 'static', slideState.animId === 0 && slideIdx === 0)}

      {/* Slider Arrows */}
      {slider.showArrows && activeSlides.length > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous banner slide"
            onClick={() => goToSlide(slideIdx - 1, 'prev')}
            className="keep-round hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 z-20 h-10 w-10 items-center justify-center border border-[#E8E8E8] bg-white/95 text-[#1F2937] hover:border-[#1F2937] hover:bg-[#F7F7F8] shadow-xs transition-colors cursor-pointer"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="Next banner slide"
            onClick={() => goToSlide(slideIdx + 1, 'next')}
            className="keep-round hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 h-10 w-10 items-center justify-center border border-[#E8E8E8] bg-white/95 text-[#1F2937] hover:border-[#1F2937] hover:bg-[#F7F7F8] shadow-xs transition-colors cursor-pointer"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      {/* Bar Dots */}
      {slider.showDots && activeSlides.length > 1 && (
        <div className="absolute bottom-5 inset-x-0 z-20 flex items-center justify-center gap-2">
          {activeSlides.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              aria-label={`Go to slide ${idx + 1}`}
              onClick={() => goToSlide(idx, idx > slideIdx ? 'next' : 'prev')}
              style={{ transform: idx === slideIdx ? 'scaleX(1)' : 'scaleX(0.375)' }}
              className={`h-1 w-8 rounded-full transition-transform transition-opacity duration-300 cursor-pointer ${
                idx === slideIdx ? 'bg-[#1F2937] opacity-100' : 'bg-[#1F2937] opacity-25 hover:opacity-60'
              }`}
            />
          ))}
        </div>
      )}
    </section>
  );
}

type HomeDataPayload = {
  featuredProducts: Product[];
  newArrivals: Product[];
  bestSellers: Product[];
  reviews: Array<Review & { product_slug?: string }>;
  blogPosts: BlogPost[];
};

let cachedHomePayload: { data: HomeDataPayload; fetchedAt: number } | null = null;

function isValidRecord(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeProducts(raw: unknown): Product[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isValidRecord).map((p) => ({
    ...p,
    variants: Array.isArray(p.variants) ? p.variants : [],
    images: Array.isArray(p.images) ? p.images : [],
    options: Array.isArray(p.options) ? p.options : [],
  })) as Product[];
}

function sanitizeHomePayload(raw: unknown): HomeDataPayload | null {
  if (!isValidRecord(raw)) return null;
  const featured = sanitizeProducts(raw.featuredProducts);
  const arrivals = sanitizeProducts(raw.newArrivals);
  const best = sanitizeProducts(raw.bestSellers);
  const reviews = Array.isArray(raw.reviews) ? (raw.reviews.filter(isValidRecord) as Array<Review & { product_slug?: string }>) : [];
  const blogPosts = Array.isArray(raw.blogPosts) ? (raw.blogPosts.filter(isValidRecord) as BlogPost[]) : [];

  return {
    featuredProducts: featured,
    newArrivals: arrivals,
    bestSellers: best,
    reviews,
    blogPosts,
  };
}

function readInitialHomePayload(): { data: HomeDataPayload; fetchedAt: number } | null {
  if (cachedHomePayload) return cachedHomePayload;
  try {
    const raw = window.localStorage.getItem(HOME_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !isValidRecord(parsed) ||
      !isValidRecord(parsed.data) ||
      parsed.buildId !== APP_BUILD_ID ||
      typeof parsed.fetchedAt !== 'number' ||
      !Number.isFinite(parsed.fetchedAt) ||
      Date.now() - parsed.fetchedAt > CACHE_TTL_MS
    ) {
      window.localStorage.removeItem(HOME_CACHE_STORAGE_KEY);
      return null;
    }
    const sanitized = sanitizeHomePayload(parsed.data);
    if (!sanitized) {
      window.localStorage.removeItem(HOME_CACHE_STORAGE_KEY);
      return null;
    }
    const entry = { data: sanitized, fetchedAt: parsed.fetchedAt };
    cachedHomePayload = entry;
    return entry;
  } catch {
    try {
      window.localStorage.removeItem(HOME_CACHE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  return null;
}

function buildEmptyHomeData(): HomeDataPayload {
  return {
    featuredProducts: [],
    newArrivals: [],
    bestSellers: [],
    reviews: [],
    blogPosts: [],
  };
}

function saveHomePayload(data: HomeDataPayload): void {
  const entry = { data, fetchedAt: Date.now() };
  cachedHomePayload = entry;
  try {
    window.localStorage.setItem(
      HOME_CACHE_STORAGE_KEY,
      JSON.stringify({ ...entry, buildId: APP_BUILD_ID })
    );
  } catch {
    // Ignore quota errors
  }
}

export function HomePage() {
  const { homepageSections, loadingBootstrap, collections, settings, navigate, showToast } = useStore();
  const initialHome = typeof window !== 'undefined' ? readInitialHomePayload() : null;
  const [loading, setLoading] = useState<boolean>(false);
  const [data, setData] = useState<HomeDataPayload>(() =>
    initialHome ? initialHome.data : buildEmptyHomeData()
  );
  const [catalogTab, setCatalogTab] = useState<'new' | 'best'>('new');
  const [newsletterEmail, setNewsletterEmail] = useState('');

  useEffect(() => {
    let cancelled = false;
    const loadHome = async (usePrefetch: boolean) => {
      try {
        let res: any = null;
        if (usePrefetch && (window as any).__OBKD_PREFETCH__?.home) {
          const prefetchedPromise = (window as any).__OBKD_PREFETCH__.home;
          (window as any).__OBKD_PREFETCH__.home = null;
          res = await prefetchedPromise;
        }
        if (!res) {
          const resp = await fetch(`/api/home?_t=${Date.now()}`, { cache: 'no-store' });
          if (resp.ok) res = await resp.json();
        }
        if (!cancelled && res && typeof res === 'object') {
          const nextData = sanitizeHomePayload(res);
          if (nextData) {
            if (!res.degraded) {
              saveHomePayload(nextData);
              setData(nextData);
            } else {
              const failedSet = new Set<string>(Array.isArray(res.failedSlices) ? res.failedSlices : []);
              setData((prev) => ({
                featuredProducts: failedSet.has('featuredProducts') ? prev.featuredProducts : nextData.featuredProducts,
                newArrivals: failedSet.has('newArrivals') ? prev.newArrivals : nextData.newArrivals,
                bestSellers: failedSet.has('bestSellers') ? prev.bestSellers : nextData.bestSellers,
                reviews: failedSet.has('reviews') ? prev.reviews : nextData.reviews,
                blogPosts: failedSet.has('blogPosts') ? prev.blogPosts : nextData.blogPosts,
              }));
            }
          }
        }
      } catch {
        // Keep currently rendered state on transient network failure
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadHome(true);
    const onCatalogUpdated = () => {
      cachedHomePayload = null;
      try {
        window.localStorage.removeItem(HOME_CACHE_STORAGE_KEY);
      } catch {
        // ignore
      }
      loadHome(false);
    };
    window.addEventListener('obkd:catalog-updated', onCatalogUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener('obkd:catalog-updated', onCatalogUpdated);
    };
  }, []);

  const handleNewsletter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newsletterEmail) return;
    try {
      const res = await apiFetch<{ message: string }>('/api/newsletter', {
        method: 'POST',
        body: JSON.stringify({ email: newsletterEmail }),
      });
      showToast(res.message, 'success');
      setNewsletterEmail('');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  if (loading || (loadingBootstrap && homepageSections.length === 0)) {
    return (
      <div className="space-y-[40px] md:space-y-[56px] lg:space-y-[80px] pb-16">
        <Skeleton className="min-h-[70svh] lg:min-h-[86svh] w-full rounded-none bg-[#F7F7F8] border-b border-[#E8E8E8]" />
        <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] space-y-6">
          <div className="flex flex-col items-center gap-3">
            <Skeleton className="h-3 w-36" />
            <Skeleton className="h-8 w-64" />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-[12px] md:gap-0 border-y border-[#E8E8E8]">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="aspect-[3/4] w-full rounded-none border border-[#E8E8E8] md:border-y-0" />
            ))}
          </div>
        </div>
        <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] space-y-6">
          <Skeleton className="h-7 w-56" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-[12px] md:gap-[20px]">
            {[1, 2, 3, 4].map((i) => (
              <ProductCardSkeleton key={i} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  const returnDays = getReturnDays(settings);
  const whatsappNumber = settings?.whatsapp_number || '923709317114';

  const visibleSections = homepageSections.filter((s) => s.is_visible);
  if (visibleSections.length === 0) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] py-20">
        <div className="rounded-2xl border border-[#E8E8E8] bg-[#F7F7F8] p-10 text-center space-y-4">
          <p className="text-[11px] uppercase tracking-[0.2em] text-[#6B7280]">Outfits By KD</p>
          <h1 className="text-3xl font-semibold text-[#1F2937]">Crafted for Warm Days &amp; Quiet Evenings</h1>
          <p className="text-sm text-[#6B7280] max-w-lg mx-auto">
            Explore our collection of tailored cotton kurtas, linen overshirts, handwoven shawls, and artisanal leather footwear.
          </p>
          <div className="pt-2">
            <Button onClick={() => navigate('/collections/all')}>Browse All Pieces</Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-[40px] md:space-y-[56px] lg:space-y-[80px] pb-20">
      {homepageSections.map((section) => {
        if (!section.is_visible) return null;

        switch (section.type) {
          case 'hero':
            return (
              <div key={section.id} className="w-full">
                <HeroBannerSlider section={section} navigate={navigate} />
                <div className="w-full border-b border-[#E8E8E8] bg-[#F7F7F8]">
                  <div className="mx-auto max-w-[1440px] px-2.5 sm:px-[24px] py-2.5 sm:py-3.5 flex flex-nowrap items-center justify-between sm:justify-center gap-1.5 sm:gap-8 md:gap-14">
                    <div className="flex items-center gap-1 sm:gap-2.5 shrink-0 whitespace-nowrap">
                      <Truck className="h-3.5 w-3.5 sm:h-[18px] sm:w-[18px] shrink-0 text-[#1F2937]" strokeWidth={1.6} />
                      <span className="text-[10px] sm:text-xs font-semibold normal-case sm:uppercase tracking-tight sm:tracking-[0.12em] text-[#1F2937]">
                        Delivery All Pakistan
                      </span>
                    </div>
                    <span className="h-3.5 w-px shrink-0 bg-[#E0E0E2]" aria-hidden="true" />
                    <div className="flex items-center gap-1 sm:gap-2.5 shrink-0 whitespace-nowrap">
                      <RotateCcw className="h-3.5 w-3.5 sm:h-[18px] sm:w-[18px] shrink-0 text-[#1F2937]" strokeWidth={1.6} />
                      <span className="text-[10px] sm:text-xs font-semibold normal-case sm:uppercase tracking-tight sm:tracking-[0.12em] text-[#1F2937]">
                        {returnDays} Day Exchange
                      </span>
                    </div>
                    <span className="h-3.5 w-px shrink-0 bg-[#E0E0E2]" aria-hidden="true" />
                    <a
                      href={`https://wa.me/${whatsappNumber}?text=${encodeURIComponent('Assalam-o-Alaikum, I want to confirm my order at Outfits By KD.')}`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 sm:gap-2.5 shrink-0 whitespace-nowrap group"
                    >
                      <MessageCircle className="h-3.5 w-3.5 sm:h-[18px] sm:w-[18px] shrink-0 text-[#15803D]" strokeWidth={1.6} />
                      <span className="text-[10px] sm:text-xs font-semibold normal-case sm:uppercase tracking-tight sm:tracking-[0.12em] text-[#1F2937] group-hover:text-[#4B5563] transition-colors">
                        Confirm on WhatsApp
                      </span>
                    </a>
                  </div>
                </div>
                <CollectionShowcase embedded />
                <div className="mt-2 md:mt-4">
                  <ShoeShowcase3D />
                </div>
                <div className="mt-2 md:mt-4">
                  <RotateCardsShowcase />
                </div>
              </div>
            );

          case 'collections':
            return (
              <RevealSection key={section.id}>
                <div className="w-full bg-[#F4F5F7] border-y border-[#E6E7EB] py-10 md:py-14">
                  {/* Intro Text Block Between Showcases and Collections */}
                  <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] pb-[24px] md:pb-[32px] lg:pb-[40px] text-center">
                    <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[#6B7280]">
                      Outfits By KD Atelier
                    </p>
                    <h2 className="text-2xl sm:text-3xl lg:text-4xl font-semibold text-[#1F2937] mt-2.5 [text-wrap:balance]">
                      {section.title || 'Tailored Silhouettes for Every Season'}
                    </h2>
                    <span className="block mx-auto my-3.5 h-[1px] w-[40px] bg-[#D1D5DB]" aria-hidden="true" />
                    <p className="text-sm text-[#6B7280] max-w-xl mx-auto">
                      {section.subtitle || 'Quality fabrics crafted for comfort, quiet refinement, and everyday wear.'}
                    </p>
                  </div>

                  {/* Seamless 4-Column Collections Strip (Desktop & Tablet) / Mobile 2-Col */}
                  <section className="mx-auto max-w-[1440px] px-4 md:px-[24px]">
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
                      {collections
                        .filter((c) => c.slug !== 'all' && c.slug !== 'new-arrivals')
                        .slice(0, 4)
                        .map((col) => {
                          const cleanColImg = resolveCleanProductImageUrl(col.image);
                          const isFootwearCol =
                            isFootwearKeyword(col.slug) ||
                            isFootwearKeyword(col.title) ||
                            isFootwearImageUrl(cleanColImg);
                          const isBagCol =
                            isBagKeyword(col.slug) ||
                            isBagKeyword(col.title) ||
                            isBagKeyword(cleanColImg);
                          const isContainedCol = isFootwearCol || isBagCol;
                          return (
                            <button
                              key={col.id}
                              type="button"
                              onClick={() => navigate(`/collections/${col.slug}`)}
                              className="group flex flex-col overflow-hidden rounded-xl border border-[#E2E4E8] bg-white text-left cursor-pointer shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:border-[#C7CBD1] md:hover:shadow-[0_6px_18px_rgba(0,0,0,0.06)] transition-colors"
                            >
                              <div className="relative aspect-[3/4] w-full overflow-hidden bg-[#EFEFF2]">
                                <ProductImage
                                  src={col.image}
                                  alt={col.title}
                                  width={420}
                                  height={560}
                                  sizes="(max-width: 767px) 50vw, 25vw"
                                  fit={isContainedCol ? 'contain' : 'cover'}
                                  isFootwear={isFootwearCol}
                                  autoContainWide
                                  objectPosition={isContainedCol ? '50% 50%' : '50% 0%'}
                                  className="h-full w-full"
                                  imgClassName={
                                    isContainedCol
                                      ? 'transition-transform duration-500 ease-out group-hover:scale-[1.04]'
                                      : 'collection-desktop-tablet-img transition-transform duration-500 ease-out group-hover:scale-105'
                                  }
                                />
                              </div>
                              <div className="flex flex-1 flex-col justify-between gap-1.5 border-t border-[#E6E7EB] bg-white px-3.5 py-3 sm:px-4 sm:py-3.5">
                                <p className="text-xs sm:text-sm font-semibold uppercase tracking-[0.08em] text-[#1F2937] leading-snug line-clamp-2 break-words">
                                  {col.title}
                                </p>
                                <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-[#6B7280] group-hover:text-[#1F2937] transition-colors">
                                  Shop Now →
                                </p>
                              </div>
                            </button>
                          );
                        })}
                    </div>
                  </section>
                </div>
              </RevealSection>
            );

          case 'featured_products':
            return (
              <RevealSection key={section.id}>
                <div className="w-full bg-[#F4F5F7] border-y border-[#E6E7EB] py-10 md:py-12">
                  <section className="mx-auto max-w-[1440px] px-4 md:px-[24px] space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E4E8] pb-4">
                      <div>
                        <h2 className="text-2xl sm:text-3xl font-semibold text-[#1F2937]">{section.title}</h2>
                        <p className="text-sm text-[#6B7280] mt-1.5">{section.subtitle}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate('/collections/all')}
                        className="text-xs font-semibold uppercase tracking-[0.12em] text-[#1F2937] hover:text-[#4B5563] hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
                      >
                        Shop All Pieces →
                      </button>
                    </div>
                    {data.featuredProducts.length === 0 ? (
                      <div className="rounded-xl border border-[#E2E4E8] bg-[#EFEFF2] p-8 text-center text-sm text-[#6B7280]">
                        New seasonal pieces are being added soon.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-[12px] md:gap-[20px]">
                        {data.featuredProducts.slice(0, 4).map((product) => (
                          <ProductCard key={product.id} product={product} />
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              </RevealSection>
            );

          case 'sale_banner':
            return (
              <RevealSection key={section.id}>
                <section className="mx-auto max-w-[1440px] px-4 md:px-[24px]">
                  <div className="rounded-2xl border border-[#E8E8E8] bg-[#F7F7F8] px-6 py-10 sm:px-12 sm:py-12 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
                    <div className="space-y-2.5 max-w-xl">
                      <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-[#6B7280]">Seasonal Archive · Code WELCOME10</p>
                      <h2 className="text-2xl sm:text-3xl font-semibold text-[#1F2937] [text-wrap:balance]">{section.title}</h2>
                      <p className="text-sm text-[#6B7280] leading-relaxed">{section.subtitle}</p>
                    </div>
                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
                      {section.content?.saleEndsAt && <CountdownClock targetIso={section.content.saleEndsAt} />}
                      <Button
                        variant="primary"
                        size="lg"
                        onClick={() => navigate(section.content?.ctaUrl || '/collections/under-8000')}
                      >
                        {section.content?.ctaText || 'Shop Seasonal Edit'}
                      </Button>
                    </div>
                  </div>
                </section>
              </RevealSection>
            );

          case 'new_arrivals':
            return (
              <RevealSection key={section.id}>
                <div className="w-full bg-[#F4F5F7] border-y border-[#E6E7EB] py-10 md:py-12">
                  <section className="mx-auto max-w-[1440px] px-4 md:px-[24px] space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E2E4E8] pb-4">
                      <div>
                        <h2 className="text-2xl sm:text-3xl font-semibold text-[#1F2937]">{section.title}</h2>
                        <p className="text-sm text-[#6B7280] mt-1.5">{section.subtitle}</p>
                      </div>
                      <Tabs
                        tabs={[
                          { id: 'new', label: 'New Arrivals' },
                          { id: 'best', label: 'Best Sellers' },
                        ]}
                        active={catalogTab}
                        onChange={(id) => setCatalogTab(id as 'new' | 'best')}
                      />
                    </div>
                    {(catalogTab === 'new' ? data.newArrivals : data.bestSellers).length === 0 ? (
                      <div className="rounded-xl border border-[#E2E4E8] bg-[#EFEFF2] p-8 text-center text-sm text-[#6B7280]">
                        No products available in this section yet.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-[12px] md:gap-[20px]">
                        {(catalogTab === 'new' ? data.newArrivals : data.bestSellers).slice(0, 4).map((product) => (
                          <ProductCard key={product.id} product={product} />
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              </RevealSection>
            );

          case 'best_sellers':
            return (
              <RevealSection key={section.id}>
                <div className="w-full bg-[#F4F5F7] border-y border-[#E6E7EB] py-10 md:py-12">
                  <section className="mx-auto max-w-[1440px] px-4 md:px-[24px] space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E4E8] pb-4">
                      <div>
                        <h2 className="text-2xl sm:text-3xl font-semibold text-[#1F2937]">{section.title}</h2>
                        <p className="text-sm text-[#6B7280] mt-1.5">{section.subtitle}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate('/collections/all?sort=best_selling')}
                        className="text-xs font-semibold uppercase tracking-[0.12em] text-[#1F2937] hover:text-[#4B5563] hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
                      >
                        Shop Best Sellers →
                      </button>
                    </div>
                    {data.bestSellers.length === 0 ? (
                      <div className="rounded-xl border border-[#E2E4E8] bg-[#EFEFF2] p-8 text-center text-sm text-[#6B7280]">
                        Best sellers will appear here as orders arrive.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-[12px] md:gap-[20px]">
                        {data.bestSellers.slice(0, Number(section.content?.limit || 4)).map((product) => (
                          <ProductCard key={product.id} product={product} />
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              </RevealSection>
            );

          case 'trust_badges':
            return null;

          case 'reviews':
            return (
              <RevealSection key={section.id}>
                <section className="mx-auto max-w-[1440px] px-4 md:px-[24px] space-y-10">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
                    <div className="lg:col-span-7 space-y-5">
                      <div className="border-b border-[#E8E8E8] pb-3">
                        <h2 className="text-2xl font-semibold text-[#1F2937]">{section.title}</h2>
                        <p className="text-sm text-[#6B7280] mt-1.5">{section.subtitle}</p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {data.reviews.slice(0, 4).map((rev) => (
                          <div key={rev.id} className="rounded-xl border border-[#E8E8E8] bg-white p-5 space-y-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
                            <RatingStars rating={rev.rating} />
                            <p className="text-sm font-semibold text-[#1F2937]">{rev.title || rev.product_title}</p>
                            <p className="text-xs leading-relaxed text-[#6B7280]">{rev.body}</p>
                            <div className="pt-1 flex items-center justify-between text-[11px] text-[#6B7280]">
                              <span className="inline-flex items-center gap-2">
                                <span className="keep-round flex h-6 w-6 items-center justify-center border border-[#E8E8E8] bg-[#F7F7F8] text-[10px] font-semibold uppercase text-[#1F2937]">
                                  {(rev.author_name || 'P').slice(0, 1)}
                                </span>
                                <span>{rev.author_name}</span>
                              </span>
                              {rev.verified_purchase ? <span className="text-[#15803D] font-medium">Verified Buyer</span> : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Journal Highlights */}
                    <div className="lg:col-span-5 space-y-5">
                      <div className="flex items-end justify-between border-b border-[#E8E8E8] pb-3">
                        <div>
                          <h2 className="text-2xl font-semibold text-[#1F2937]">Atelier Journal</h2>
                          <p className="text-sm text-[#6B7280] mt-1.5">Material notes &amp; craft stories.</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => navigate('/blog')}
                          className="text-xs font-semibold uppercase tracking-[0.1em] text-[#1F2937] hover:underline cursor-pointer"
                        >
                          Read All →
                        </button>
                      </div>
                      <div className="space-y-4">
                        {data.blogPosts.slice(0, 2).map((post) => (
                          <button
                            key={post.id}
                            type="button"
                            onClick={() => navigate(`/blog/${post.slug}`)}
                            className="group flex gap-4 rounded-xl border border-[#E8E8E8] bg-white p-3 text-left hover:border-[#D1D5DB] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors w-full cursor-pointer"
                          >
                            <ProductImage src={post.cover_image} alt={post.title} width={96} height={80} sizes="96px" className="h-20 w-24 shrink-0 rounded-lg" />
                            <div className="min-w-0 space-y-1">
                              <p className="text-[11px] uppercase tracking-wider text-[#6B7280]">{post.author}</p>
                              <h3 className="text-sm font-semibold text-[#1F2937] group-hover:text-[#4B5563] line-clamp-2 transition-colors">
                                {post.title}
                              </h3>
                              <p className="text-xs text-[#6B7280] line-clamp-1">{post.excerpt}</p>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </section>
              </RevealSection>
            );

          case 'newsletter':
            return (
              <RevealSection key={section.id}>
                <section className="mx-auto max-w-[1440px] px-4 md:px-[24px]">
                  <div className="rounded-2xl border border-[#E8E8E8] bg-[#F7F7F8] px-6 py-10 sm:px-12 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                    <div className="max-w-lg space-y-1.5">
                      <h2 className="text-2xl font-semibold text-[#1F2937]">{section.title}</h2>
                      <p className="text-sm text-[#6B7280]">{section.subtitle}</p>
                    </div>
                    <form onSubmit={handleNewsletter} className="flex flex-col sm:flex-row w-full md:w-auto gap-2">
                      <input
                        type="email"
                        required
                        value={newsletterEmail}
                        onChange={(e) => setNewsletterEmail(e.target.value)}
                        placeholder="Enter your email"
                        className="flex-1 md:w-72 rounded-lg border border-[#E8E8E8] bg-white px-4 py-2.5 text-sm text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none"
                      />
                      <Button type="submit">Join Dispatch</Button>
                    </form>
                  </div>
                </section>
              </RevealSection>
            );

          default:
            return null;
        }
      })}
    </div>
  );
}

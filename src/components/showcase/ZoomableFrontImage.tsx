import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Package, ZoomIn, ZoomOut } from 'lucide-react';
import { buildImageSrcSet } from '../../utils/imageOptimize';

export interface ZoomableFrontImageProps {
  src: string;
  alt: string;
  shadowFilter?: string;
  containerClassName?: string;
  surfaceClassName?: string;
  paddingClassName?: string;
  imgClassName?: string;
  zoomScale?: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

interface ContentBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Computes the exact rendered box of an `object-fit: contain` image inside a
 * container so hover-zoom and touch pan cover 100% of the visible image from
 * edge to edge with zero cropping or half-viewport clipping.
 */
function getContainedImageBox(
  containerW: number,
  containerH: number,
  naturalW: number,
  naturalH: number
): ContentBox {
  if (containerW <= 0 || containerH <= 0 || naturalW <= 0 || naturalH <= 0) {
    return { left: 0, top: 0, width: Math.max(1, containerW), height: Math.max(1, containerH) };
  }
  const containerRatio = containerW / containerH;
  const imgRatio = naturalW / naturalH;
  if (imgRatio > containerRatio) {
    const width = containerW;
    const height = width / imgRatio;
    return { left: 0, top: (containerH - height) / 2, width, height };
  }
  const height = containerH;
  const width = height * imgRatio;
  return { left: (containerW - width) / 2, top: 0, width, height };
}

/**
 * Front-only studio product viewer with full-image contain display and
 * edge-to-edge precision zoom:
 * - Always renders the complete uncropped image (`object-fit: contain`).
 * - Desktop (mouse): hover magnifies the exact area under the cursor across the
 *   entire image; leaving the image resets cleanly to 1x.
 * - Mobile (touch): tap anywhere to zoom in on that exact spot, drag to pan
 *   across the entire zoomed image, double-tap or tap the zoom button to reset.
 */
export function ZoomableFrontImage({
  src,
  alt,
  shadowFilter = 'none',
  containerClassName = 'h-[260px] sm:h-[300px] max-w-[400px]',
  surfaceClassName = 'border-0 bg-white',
  paddingClassName = 'p-2 sm:p-3',
  imgClassName = '',
  zoomScale = 2.4,
}: ZoomableFrontImageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);

  // Desktop hover-zoom state (percentage within the full stage)
  const [hoverZoom, setHoverZoom] = useState(false);
  const [hoverOrigin, setHoverOrigin] = useState({ x: 50, y: 50 });

  // Touch tap-to-zoom + drag-to-pan state (px translation from center)
  const [touchZoomed, setTouchZoomed] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const lastTapRef = useRef(0);
  const dragRef = useRef({
    active: false,
    moved: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
  });

  useEffect(() => {
    setFailed(false);
    setHoverZoom(false);
    setHoverOrigin({ x: 50, y: 50 });
    setTouchZoomed(false);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);
  }, [src]);

  const measureContentBox = useCallback(() => {
    const stageEl = stageRef.current;
    const imgEl = imgRef.current;
    if (!stageEl) return null;
    const rect = stageEl.getBoundingClientRect();
    const box = getContainedImageBox(
      rect.width,
      rect.height,
      imgEl?.naturalWidth || rect.width,
      imgEl?.naturalHeight || rect.height
    );
    return { rect, box };
  }, []);

  const clampPan = useCallback(
    (nx: number, ny: number) => {
      const measured = measureContentBox();
      if (!measured) return { x: 0, y: 0 };
      const { rect, box } = measured;
      // Allow panning so every single edge of the zoomed image can reach the viewport edge
      const scaledW = box.width * zoomScale;
      const scaledH = box.height * zoomScale;
      const maxX = Math.max(0, (scaledW - rect.width) / 2);
      const maxY = Math.max(0, (scaledH - rect.height) / 2);
      return {
        x: clamp(nx, -maxX, maxX),
        y: clamp(ny, -maxY, maxY),
      };
    },
    [measureContentBox, zoomScale]
  );

  const computeHoverOriginPct = useCallback(
    (clientX: number, clientY: number) => {
      const measured = measureContentBox();
      if (!measured) return { x: 50, y: 50 };
      const { rect, box } = measured;
      // Map pointer relative to the actual visible image rect into stage percentages
      // so hovering top-left/bottom-right of the image reaches 0% / 100% cleanly
      const relX = clamp((clientX - rect.left - box.left) / Math.max(1, box.width), 0, 1);
      const relY = clamp((clientY - rect.top - box.top) / Math.max(1, box.height), 0, 1);
      const stageX = ((box.left + relX * box.width) / Math.max(1, rect.width)) * 100;
      const stageY = ((box.top + relY * box.height) / Math.max(1, rect.height)) * 100;
      return {
        x: clamp(stageX, 0, 100),
        y: clamp(stageY, 0, 100),
      };
    },
    [measureContentBox]
  );

  const resetAllZoom = useCallback(() => {
    setHoverZoom(false);
    setHoverOrigin({ x: 50, y: 50 });
    setTouchZoomed(false);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);
  }, []);

  // Mouse hover handlers (desktop)
  const handlePointerEnter = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || failed) return;
    setHoverOrigin(computeHoverOriginPct(e.clientX, e.clientY));
    setHoverZoom(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (failed) return;
    if (e.pointerType === 'mouse') {
      setHoverOrigin(computeHoverOriginPct(e.clientX, e.clientY));
      if (!hoverZoom) setHoverZoom(true);
      return;
    }

    // Touch pan when zoomed
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId || !touchZoomed) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) > 4) {
      d.moved = true;
      setIsDragging(true);
    }
    if (d.moved) {
      e.preventDefault();
      setPan(clampPan(d.startPanX + dx, d.startPanY + dy));
    }
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse') {
      setHoverZoom(false);
      setHoverOrigin({ x: 50, y: 50 });
    }
  };

  // Touch tap-to-zoom, drag-to-pan, double-tap-to-reset handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' || failed) return;
    dragRef.current = {
      active: true,
      moved: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
    };
    if (touchZoomed) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' || failed) return;
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    d.active = false;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (d.moved) {
      d.moved = false;
      return;
    }

    const now = Date.now();
    const isDoubleTap = now - lastTapRef.current < 300;
    lastTapRef.current = now;

    if (isDoubleTap) {
      resetAllZoom();
      return;
    }

    if (!touchZoomed) {
      const measured = measureContentBox();
      if (measured) {
        const { rect } = measured;
        const relX = e.clientX - (rect.left + rect.width / 2);
        const relY = e.clientY - (rect.top + rect.height / 2);
        setTouchZoomed(true);
        setPan(clampPan(-relX * (zoomScale - 1), -relY * (zoomScale - 1)));
      }
    }
  };

  const handlePointerCancel = () => {
    dragRef.current.active = false;
    dragRef.current.moved = false;
    setIsDragging(false);
  };

  const handleDoubleClick = () => {
    if (failed) return;
    if (touchZoomed || hoverZoom) {
      resetAllZoom();
    }
  };

  const activeFilter = shadowFilter && shadowFilter !== 'none' ? shadowFilter : undefined;

  // Apply transform on the inner viewport wrapper so `object-fit: contain` always
  // displays 100% of the uncropped image and zoom covers its full extent cleanly.
  const transformStyle: React.CSSProperties = touchZoomed
    ? {
        transformOrigin: '50% 50%',
        transform: `translate3d(${pan.x.toFixed(1)}px, ${pan.y.toFixed(1)}px, 0) scale(${zoomScale})`,
        transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
      }
    : hoverZoom
      ? {
          transformOrigin: `${hoverOrigin.x.toFixed(2)}% ${hoverOrigin.y.toFixed(2)}%`,
          transform: `scale(${zoomScale})`,
          transition: 'transform 160ms ease-out',
        }
      : {
          transformOrigin: '50% 50%',
          transform: 'translate3d(0px, 0px, 0) scale(1)',
          transition: 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
        };

  return (
    <div
      className={`relative isolate mx-auto w-full select-none overflow-hidden rounded-xl bg-white ${surfaceClassName} ${containerClassName}`}
    >
      <div
        ref={stageRef}
        onPointerEnter={handlePointerEnter}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onDoubleClick={handleDoubleClick}
        style={{ touchAction: touchZoomed ? 'none' : 'pan-y' }}
        className={`relative flex h-full w-full items-center justify-center overflow-hidden ${paddingClassName} ${
          touchZoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
        }`}
      >
        {failed || !src ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-center">
            <Package className="h-7 w-7 text-[#9CA3AF]" strokeWidth={1.5} />
            <span className="text-xs text-[#6B7280]">{alt}</span>
          </div>
        ) : (
          <div
            style={transformStyle}
            className="flex h-full w-full items-center justify-center will-change-transform"
          >
            <img
              ref={imgRef}
              src={src}
              srcSet={buildImageSrcSet(src)}
              sizes="(max-width: 640px) 92vw, 520px"
              alt={alt}
              width={640}
              height={800}
              loading="eager"
              decoding="async"
              draggable={false}
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
              style={{
                objectFit: 'contain',
                objectPosition: 'center center',
                ...(activeFilter ? { filter: activeFilter } : {}),
              }}
              className={`block h-full w-full max-h-full max-w-full object-contain object-center select-none pointer-events-none ${imgClassName}`}
            />
          </div>
        )}
      </div>

      {/* Subtle zoom toggle / hint */}
      {!failed && src && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (touchZoomed || hoverZoom) {
              resetAllZoom();
            } else {
              setTouchZoomed(true);
              setPan({ x: 0, y: 0 });
            }
          }}
          aria-label={touchZoomed ? 'Reset zoom' : 'Zoom image'}
          className={`absolute bottom-2.5 right-2.5 z-10 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-medium text-[#4B5563] shadow-sm ring-1 ring-black/10 transition-opacity duration-200 cursor-pointer ${
            hoverZoom ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          {touchZoomed ? (
            <ZoomOut className="h-3 w-3 text-[#1F2937]" strokeWidth={1.8} />
          ) : (
            <ZoomIn className="h-3 w-3 text-[#6B7280]" strokeWidth={1.8} />
          )}
          <span className="hidden sm:inline">{touchZoomed ? 'Reset zoom' : 'Hover to zoom'}</span>
          <span className="sm:hidden">{touchZoomed ? 'Drag · Tap to reset' : 'Tap to zoom'}</span>
        </button>
      )}
    </div>
  );
}

/**
 * Returns optimized local WebP URLs safely without rewriting Supabase Storage paths
 * to the paid `/render/image/public/` transformation endpoint, which fails on
 * free-tier Supabase projects.
 */
export function optimizeImageUrl(
  src: string | null | undefined,
  width: number,
  _quality = 82
): string {
  if (!src) return '';
  const trimmed = src.trim();
  const webp = trimmed
    .replace(/(\/src\/assets\/images\/[a-zA-Z0-9_-]+)\.jpe?g(\?.*)?$/i, '$1.webp$2')
    .replace(/(\/src\/assets\/images\/(?:cutout_[a-z_]+|shoe_[a-z_]+_cutout))\.png(\?.*)?$/i, '$1.webp$2');

  if (width > 0 && width <= 460 && /^\/src\/assets\/images\//.test(webp) && webp.includes('.webp')) {
    if (/\/src\/assets\/images\/(garment_|showcase_|cutout_|shoe_[a-z_]+_cutout|hoodie_)/i.test(webp) && !/hanger_empty|-sm\.webp|-md\.webp/i.test(webp)) {
      return webp.replace(/\.webp(\?.*)?$/i, '-sm.webp$1');
    }
  }
  return webp;
}

export function buildImageSrcSet(
  src: string | null | undefined,
  _widths: number[] = [400, 640, 960, 1280],
  _quality = 82
): string | undefined {
  if (!src) return undefined;
  const trimmed = src.trim();
  const webp = trimmed
    .replace(/(\/src\/assets\/images\/[a-zA-Z0-9_-]+)\.jpe?g(\?.*)?$/i, '$1.webp$2')
    .replace(/(\/src\/assets\/images\/(?:cutout_[a-z_]+|shoe_[a-z_]+_cutout))\.png(\?.*)?$/i, '$1.webp$2');

  if (!/^\/src\/assets\/images\//.test(webp) || !/\.webp(\?.*)?$/i.test(webp)) {
    return undefined;
  }
  if (/-sm\.webp|-md\.webp|hanger_empty/i.test(webp)) {
    return undefined;
  }

  const sm = webp.replace(/\.webp(\?.*)?$/i, '-sm.webp$1');
  if (/\/src\/assets\/images\/(hero_atelier_editorial_|artisanal_leather_shawl_craft_)/i.test(webp)) {
    const md = webp.replace(/\.webp(\?.*)?$/i, '-md.webp$1');
    return `${sm} 640w, ${md} 1024w, ${webp} 1376w`;
  }
  if (/\/src\/assets\/images\/hoodie_/i.test(webp)) {
    return `${sm} 400w, ${webp} 640w`;
  }
  if (/\/src\/assets\/images\/(garment_|showcase_)/i.test(webp)) {
    return `${sm} 420w, ${webp} 800w`;
  }
  if (/\/src\/assets\/images\/cutout_/i.test(webp)) {
    return `${sm} 360w, ${webp} 600w`;
  }
  if (/\/src\/assets\/images\/shoe_[a-z_]+_cutout/i.test(webp)) {
    return `${sm} 400w, ${webp} 700w`;
  }
  return undefined;
}

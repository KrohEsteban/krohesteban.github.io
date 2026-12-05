// Shared contract between the generated Open Graph image (src/pages/og.jpg.ts)
// and the meta tags in src/pages/index.astro, so the declared dimensions cannot
// diverge from the emitted file.
export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

// Matte sampled from the sky in src/assets/perfil.jpg, so the padding of the
// uncropped portrait blends with the photo instead of framing it in black.
export const OG_BACKGROUND = '#f6f7fa';

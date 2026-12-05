import type { APIRoute } from 'astro';
import path from 'node:path';
import sharp from 'sharp';
import { OG_BACKGROUND, OG_HEIGHT, OG_WIDTH } from '../data/og';

// The portrait is 1279×1917. A 1200×630 `cover` crop keeps only ~671 source
// rows (35 % of the height) while the head spans ~920 rows, so any cover crop
// cuts through the head. The portrait is therefore fitted whole onto a matte of
// the exact Open Graph size.
const portraitPath = path.join(process.cwd(), 'src/assets/perfil.jpg');

export const GET: APIRoute = async () => {
  const image = await sharp(portraitPath)
    .resize(OG_WIDTH, OG_HEIGHT, { fit: 'contain', background: OG_BACKGROUND })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();

  return new Response(new Uint8Array(image), {
    headers: { 'Content-Type': 'image/jpeg' },
  });
};

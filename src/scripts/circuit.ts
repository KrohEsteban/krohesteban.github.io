// Deterministic decorative PCB layer shared by the build (PcbLayer.astro)
// and the client script (src/pages/index.astro).

export const CIRCUIT_SEED = 20261231;

export const SILKSCREEN_REFS = [
  'R4',
  'C7',
  'TP1',
  'J2',
  '3V3',
  'GND',
  'TX',
  'RX',
  'SCL',
  'SDA',
] as const;

type Point = [number, number];

interface Core {
  section: string;
  x: number;
  y: number;
  w: number;
  h: number;
  contentTop: number | null;
}

interface RouteSegment {
  live: SVGPathElement;
  length: number;
  yStart: number;
  yEnd: number;
  kind: 'pre' | 'post' | 'full';
}

interface SectionBand {
  id: string;
  top: number;
  bottom: number;
  height: number;
}

interface XRange {
  min: number;
  max: number;
}

const TRACE_COLORS = [
  'rgba(0,255,225,.30)',
  'rgba(143,160,179,.26)',
  'rgba(179,156,255,.26)',
  'rgba(255,182,72,.20)',
] as const;

const BASE_STROKE =
  'fill="none" stroke="rgba(0,255,225,.20)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
const LIVE_STROKE =
  'fill="none" stroke="#00ffe1" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="filter:drop-shadow(0 0 5px rgba(0,255,225,.85))"';

const MOBILE_ROUTE_X = 8;
const FRAME_INSET = 12;
const FRAME_CORNER = 18;
const DECOR_DENSITY = 0.85;
const HANDOFF_MARGIN = 32;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export interface HockeyScrollState {
  pinned: boolean;
  progress: number;
  before: boolean;
  after: boolean;
  stickyTop: number;
  stageHeight: number;
}

export const getHockeyScrollState = (): HockeyScrollState => {
  const track = document.getElementById('tlTrack');
  const stage = document.querySelector<HTMLElement>('.tl-stage');
  if (!track || !stage) {
    return { pinned: false, progress: 0, before: true, after: false, stickyTop: 0, stageHeight: 0 };
  }
  const rect = track.getBoundingClientRect();
  const stageRect = stage.getBoundingClientRect();
  const parsedTop = Number.parseFloat(getComputedStyle(stage).top);
  const stickyTop = Number.isFinite(parsedTop) ? parsedTop : 0;
  const stageHeight = stageRect.height || stage.clientHeight;
  const total = rect.height - stageHeight;
  const progress = total > 0 ? clamp((stickyTop - rect.top) / total, 0, 1) : 0;
  const pinned = rect.top <= stickyTop + 0.5 && rect.bottom >= stickyTop + stageHeight - 0.5;
  return {
    pinned,
    progress,
    before: rect.top > stickyTop + 0.5,
    after: rect.bottom < stickyTop + stageHeight - 0.5,
    stickyTop,
    stageHeight,
  };
};

export function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const linePath = (points: Point[]): string =>
  points
    .map((point, index) => `${index ? 'L' : 'M'} ${point[0].toFixed(1)} ${point[1].toFixed(1)}`)
    .join(' ');

const alpha = (color: string, value: string): string => color.replace(/[\d.]+\)$/, `${value})`);

const parseSeed = (value: string | number | null | undefined): number | undefined => {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string' && value.trim() === '') return undefined;
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(numeric) || numeric < 0 || numeric > 0xffffffff) return undefined;
  return numeric >>> 0;
};

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let routeSegments: RouteSegment[] = [];
let frameLength = 0;
let lastHockeyProgress = 0;
let routeLaneBoardX = MOBILE_ROUTE_X;
let boardHeight = 1;
let trackTopBoard = 0;
let trackBottomBoard = 0;
let preRouteEndBoardY = 0;
let frameResizeObserver: ResizeObserver | null = null;
let frameObserverFrame = 0;
let observedPanel: HTMLElement | null = null;
let frameObserverLifecycleBound = false;
let lastPanelSizeKey = '';

export function buildCircuit(seedOverride?: number): void {
  const svg = document.getElementById('pcb') as SVGSVGElement | null;
  const board = document.querySelector<HTMLElement>('.board-inner');
  if (!svg || !board) return;

  const width = board.clientWidth;
  const height = Math.max(1, Math.round(board.clientHeight));
  if (width <= 0) return;

  const mobile = window.matchMedia('(max-width: 820px)').matches;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));

  const boardRect = board.getBoundingClientRect();
  const track = document.getElementById('tlTrack');
  const trackRect = track?.getBoundingClientRect();
  const trackTop = trackRect ? trackRect.top - boardRect.top : 0;
  const trackBottom = trackRect ? trackRect.bottom - boardRect.top : height;
  boardHeight = height;
  trackTopBoard = trackTop;
  trackBottomBoard = trackBottom;
  const chips = Array.from(document.querySelectorAll<HTMLElement>('.chip[data-chip-node]'));
  const cores: Core[] = chips.map((chip) => {
    const rect = chip.getBoundingClientRect();
    const contentRect = chip.closest('section')?.querySelector<HTMLElement>('.sec-content')?.getBoundingClientRect();
    return {
      section: chip.dataset.section ?? '',
      x: rect.left + rect.width / 2 - boardRect.left,
      y: rect.top + rect.height / 2 - boardRect.top,
      w: rect.width,
      h: rect.height,
      contentTop: contentRect ? contentRect.top - boardRect.top : null,
    };
  });
  if (cores.length === 0) return;

  const sectionBands: SectionBand[] = Array.from(
    document.querySelectorAll<HTMLElement>('main section[id]'),
  )
    .map((section) => {
      const rect = section.getBoundingClientRect();
      return {
        id: section.id,
        top: rect.top - boardRect.top,
        bottom: rect.bottom - boardRect.top,
        height: rect.height,
      };
    })
    .filter((band) => band.height > 0);
  if (sectionBands.length === 0) sectionBands.push({ id: 'page', top: 0, bottom: height, height });
  const getRanges = (): XRange[] => {
    if (mobile) {
      return [
        { min: 3, max: 11 },
        { min: width - 11, max: width - 3 },
      ];
    }
    return [{ min: 6, max: width - 6 }];
  };

  const seed = parseSeed(seedOverride) ?? parseSeed(svg.dataset.seed) ?? CIRCUIT_SEED;
  const rnd = mulberry32(seed);

  const decor: string[] = [];
  const pads: string[] = [];
  const labels: string[] = [];
  const pick = () => TRACE_COLORS[Math.floor(rnd() * TRACE_COLORS.length)] ?? TRACE_COLORS[0];
  const keepDecor = () => rnd() < DECOR_DENSITY;

  const trace = (points: Point[], color: string, strokeWidth = 1.4) => {
    decor.push(
      `<path d="${linePath(points)}" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`,
    );
  };

  const via = (x: number, y: number, radius = 2.4, color = 'rgba(0,255,225,.42)') => {
    pads.push(
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${radius}" fill="#0a0e13" stroke="${color}" stroke-width="1.4"/>`,
    );
  };

  const padRect = (x: number, y: number, w: number, h: number, color = 'rgba(0,255,225,.35)') => {
    pads.push(
      `<rect x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" width="${w}" height="${h}" rx="1.4" fill="${color}"/>`,
    );
  };

  /* Traces radiating from the pins on all four sides of every core. */
  cores.forEach((core) => {
    const half = core.w / 2;
    const pinSpan = core.w - 18;
    const perSide = mobile ? 2 : 4;

    (['t', 'r', 'b', 'l'] as const).forEach((side) => {
      for (let k = 0; k < perSide; k += 1) {
        if (!keepDecor()) continue;
        const along = (k + 0.5) / perSide;
        let x: number;
        let y: number;
        let ox: number;
        let oy: number;
        let tx: number;
        let ty: number;

        if (side === 't') {
          x = core.x - half + 9 + along * pinSpan;
          y = core.y - half - 7;
          ox = 0;
          oy = -1;
          tx = 1;
          ty = 0;
        } else if (side === 'b') {
          x = core.x - half + 9 + along * pinSpan;
          y = core.y + half + 7;
          ox = 0;
          oy = 1;
          tx = 1;
          ty = 0;
        } else if (side === 'l') {
          x = core.x - half - 7;
          y = core.y - half + 9 + along * pinSpan;
          ox = -1;
          oy = 0;
          tx = 0;
          ty = 1;
        } else {
          x = core.x + half + 7;
          y = core.y - half + 9 + along * pinSpan;
          ox = 1;
          oy = 0;
          tx = 0;
          ty = 1;
        }

        if (mobile) {
          const chipTop = core.y - core.h / 2;
          const chipBottom = core.y + core.h / 2;
          const contentTop = core.contentTop ?? chipBottom + 12;
          const points: Point[] = [[x, y]];

          if (side === 't') {
            const dir = rnd() < 0.5 ? -1 : 1;
            const l1 = 3 + rnd() * 6;
            const l2 = 3 + rnd() * 6;
            const l3 = 2 + rnd() * 4;
            let px = x;
            let py = y - l1;
            points.push([px, py]);
            px += dir * l2;
            py -= l2;
            points.push([px, py]);
            py -= l3;
            points.push([px, py]);
          } else if (side === 'r') {
            const dir = rnd() < 0.5 ? -1 : 1;
            const bypassY = Math.max(6, chipTop - 7 - rnd() * 6);
            const reach = 3 + rnd() * 6;
            const rise = 2 + rnd() * 3;
            points.push([x, bypassY]);
            const px = x + dir * reach;
            const py = bypassY - reach;
            points.push([px, py]);
            points.push([px, Math.max(6, py - rise)]);
          } else if (side === 'l') {
            const dir = rnd() < 0.5 ? -1 : 1;
            const shift = 2.5 + rnd() * 2.5;
            const px = x - shift;
            const py = y + dir * shift;
            const len = 4 + rnd() * 8;
            points.push([px, py]);
            points.push([px, clamp(py + dir * len, 6, height - 6)]);
          } else {
            const maxY = Math.min(contentTop - 5, height - 6);
            const step = Math.max(0.5, Math.min(1.4 + rnd() * 0.8, maxY - y));
            const dir = rnd() < 0.5 ? -1 : 1;
            points.push([x + dir * step, y + step]);
          }

          const color = pick();
          trace(points, color, 1.2 + rnd() * 0.4);
          const end = points[points.length - 1];
          if (!end) continue;
          if (rnd() < 0.55) via(end[0], end[1], 1.6, alpha(color, '0.55'));
          else padRect(end[0], end[1], rnd() < 0.5 ? 3 : 4, rnd() < 0.5 ? 3 : 5, alpha(color, '0.5'));
          continue;
        }

        const dir = rnd() < 0.5 ? -1 : 1;
        const l1 = 8 + rnd() * 18;
        const l2 = 10 + rnd() * 24;
        const l3 = 8 + rnd() * 26;
        const points: Point[] = [[x, y]];

        let px = x + ox * l1;
        let py = y + oy * l1;
        points.push([px, py]);
        px += (ox * 0.707 + tx * dir * 0.707) * l2;
        py += (oy * 0.707 + ty * dir * 0.707) * l2;
        points.push([px, py]);
        px += ox * l3;
        py += oy * l3;
        points.push([px, py]);

        if (rnd() < 0.45) {
          const l4 = 8 + rnd() * 22;
          px += tx * dir * l4;
          py += ty * dir * l4;
          points.push([px, py]);
        }

        if (points.slice(1).some((point) => point[0] < 4 || point[0] > width - 4 || point[1] < 4 || point[1] > height - 4)) {
          continue;
        }

        const color = pick();
        trace(points, color, 1.2 + rnd() * 0.6);
        const end = points[points.length - 1];
        if (!end) continue;
        if (rnd() < 0.6) via(end[0], end[1], 2.2 + rnd() * 1.2, alpha(color, '0.55'));
        else padRect(end[0], end[1], rnd() < 0.5 ? 5 : 7, rnd() < 0.5 ? 5 : 9, alpha(color, '0.5'));
      }
    });
  });

  /* Long and mid wandering traces distributed through every section band. */
  sectionBands.forEach((band) => {
    const ranges = getRanges();
    const bandTop = Math.max(6, band.top + 8);
    const bandBottom = Math.min(height - 6, band.bottom - 8);
    const bandHeight = bandBottom - bandTop;
    if (bandHeight < 12) return;

    const maxCount = mobile ? (band.id === 'hockey' ? 10 : 6) : band.id === 'hockey' ? 18 : 26;
    const rawCount = mobile ? Math.round(bandHeight / 180) : Math.round(bandHeight / 80);
    const count = Math.max(mobile ? 2 : 8, Math.min(maxCount, rawCount));

    for (let i = 0; i < count; i += 1) {
      if (!keepDecor()) continue;
      const range = ranges[Math.floor(rnd() * ranges.length)] ?? ranges[0];
      if (!range) continue;
      const span = range.max - range.min;
      if (span <= 0) continue;
      const color = pick();
      const strokeWidth = (mobile ? 1 : 0.9) + rnd() * 0.7;
      const longTrace = rnd() < 0.5;
      const segments = longTrace
        ? mobile
          ? 3 + Math.floor(rnd() * 2)
          : 4 + Math.floor(rnd() * 3)
        : mobile
          ? 2
          : 2 + Math.floor(rnd() * 2);
      let x = range.min + rnd() * span;
      let y = bandTop + rnd() * bandHeight;
      const points: Point[] = [[x, y]];
      const dir = rnd() < 0.5 ? -1 : 1;
      let ok = true;

      for (let segment = 0; segment < segments; segment += 1) {
        const stepDir = segment === 0 || rnd() < 0.3 ? dir : -dir;
        y += (mobile ? 18 + rnd() * 36 : 26 + rnd() * 54) * stepDir;
        if (y < bandTop || y > bandBottom) {
          ok = false;
          break;
        }
        points.push([x, y]);
        const maxStep = mobile ? 2 + rnd() * 4 : Math.min(span * 0.35, 8 + rnd() * 26);
        const targetX = clamp(x + (rnd() < 0.5 ? -1 : 1) * maxStep, range.min, range.max);
        const dx = Math.abs(targetX - x);
        x = targetX;
        y += dx;
        if (y > bandBottom) {
          ok = false;
          break;
        }
        points.push([x, y]);
      }

      const end = points[points.length - 1];
      if (!ok || !end || points.length < 2) continue;
      trace(points, color, strokeWidth);
      if (rnd() < 0.7) via(end[0], end[1], mobile ? 1.7 : 2 + rnd() * 0.8, alpha(color, '0.55'));
      else padRect(end[0], end[1], mobile ? 3 : 4 + rnd() * 2, mobile ? 3 : 4 + rnd() * 4, alpha(color, '0.5'));
    }
  });

  /* Pads, hex clusters and honeycomb dots distributed through every section. */
  const hex = (cx: number, cy: number, radius: number, fill = 'none') => {
    const points: Point[] = [];
    for (let k = 0; k < 6; k += 1) {
      const angle = (Math.PI / 180) * (60 * k - 30);
      points.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
    }
    const d = `M ${points.map((point) => `${point[0].toFixed(1)} ${point[1].toFixed(1)}`).join(' L ')} Z`;
    decor.push(`<path d="${d}" fill="${fill}" stroke="rgba(0,255,225,.35)" stroke-width="1.6"/>`);
  };

  sectionBands.forEach((band) => {
    const ranges = getRanges();
    const bandTop = Math.max(8, band.top + 14);
    const bandBottom = Math.min(height - 8, band.bottom - 14);
    const bandHeight = bandBottom - bandTop;
    if (bandHeight < 18) return;

    if (mobile) {
      for (let i = 0; i < 2; i += 1) {
        if (!keepDecor()) continue;
        const range = ranges[Math.floor(rnd() * ranges.length)] ?? ranges[0];
        if (!range) continue;
        const x = range.min + rnd() * (range.max - range.min);
        const y = bandTop + rnd() * bandHeight;
        const color = alpha(pick(), '0.4');
        if (rnd() < 0.5) via(x, y, 1.5, color);
        else padRect(x, y, 2.2, 3.2, color);
      }
      return;
    }

    const widest = ranges.reduce<XRange | undefined>((best, range) => {
      if (!best || range.max - range.min > best.max - best.min) return range;
      return best;
    }, undefined);
    if (!widest) return;
    const span = widest.max - widest.min;
    if (span < 40) return;

    for (let i = 0; i < 2; i += 1) {
      if (!keepDecor()) continue;
      const horizontal = rnd() < 0.6;
      const spacing = 8 + rnd() * 3;
      const groupWidth = horizontal ? 3 * spacing + 4 : 8;
      const groupHeight = horizontal ? 8 : 3 * spacing + 4;
      if (span < groupWidth + 16 || bandHeight < groupHeight + 20) continue;
      const x = widest.min + 8 + rnd() * (span - groupWidth - 16);
      const y = horizontal
        ? bandTop + 10 + rnd() * (bandHeight - 20)
        : bandTop + 6 + groupHeight / 2 + rnd() * (bandHeight - groupHeight - 12);
      const color = alpha(pick(), '0.36');
      for (let k = 0; k < 4; k += 1) {
        if (horizontal) padRect(x + k * spacing, y, 4, 8, color);
        else padRect(x, y + k * spacing, 8, 4, color);
      }
    }

    const gridCount = bandHeight > 1500 ? 3 : 1;
    for (let i = 0; i < gridCount; i += 1) {
      if (!keepDecor()) continue;
      const gx = widest.min + 6 + rnd() * Math.max(1, span - 40);
      const gy = bandTop + 6 + rnd() * Math.max(1, bandHeight - 40);
      const color = alpha(pick(), '0.45');
      for (let row = 0; row < 4; row += 1) {
        for (let col = 0; col < 5; col += 1) {
          padRect(gx + col * 6 + (row % 2) * 3, gy + row * 6, 2.4, 2.4, color);
        }
      }
    }

    const clusterCount = bandHeight > 1500 ? 2 : 1;
    for (let i = 0; i < clusterCount; i += 1) {
      if (!keepDecor()) continue;
      const scale = Math.min(0.85, Math.max(0.32, (span - 14) / 100));
      const minX = widest.min + 34 * scale + 4;
      const maxX = widest.max - 58 * scale - 4;
      const minY = bandTop + 34 * scale;
      const maxY = bandBottom - 104 * scale;
      if (maxX <= minX || maxY <= minY) continue;
      const hx = minX + rnd() * (maxX - minX);
      const hy = minY + rnd() * (maxY - minY);
      hex(hx, hy, 26 * scale, 'rgba(0,255,225,.06)');
      hex(hx + 38 * scale, hy + 22 * scale, 20 * scale);
      hex(hx - 8 * scale, hy + 44 * scale, 18 * scale);
      hex(hx + 30 * scale, hy + 62 * scale, 15 * scale, 'rgba(179,156,255,.10)');
      via(hx - 34 * scale, hy + 24 * scale, 3.4);
      via(hx + 10 * scale, hy + 88 * scale, 2.6);
    }
  });

  /* Silkscreen references distributed through every section. */
  const refsDataset = svg.dataset.refs?.split(' ').filter(Boolean);
  const refs = refsDataset && refsDataset.length > 0 ? refsDataset : [...SILKSCREEN_REFS];
  const mobileRefs = refs.filter((ref) => ref.length <= 2);
  let refCursor = 0;
  sectionBands.forEach((band) => {
    const ranges = getRanges();
    const bandTop = Math.max(8, band.top + 10);
    const bandBottom = Math.min(height - 8, band.bottom - 10);
    if (bandBottom <= bandTop) return;
    if (mobile) {
      if (!keepDecor()) return;
      const ty = bandTop + rnd() * (bandBottom - bandTop);
      const label = mobileRefs[refCursor % Math.max(1, mobileRefs.length)] ?? 'R4';
      refCursor += 1;
      labels.push(
        `<text x="${(width - 2).toFixed(0)}" y="${ty.toFixed(0)}" fill="rgba(143,160,179,.45)" font-family="ui-monospace,Menlo,monospace" font-size="7" letter-spacing=".4" text-anchor="end">${label}</text>`,
      );
      return;
    }
    const range = ranges[0];
    if (!range) return;
    const labelCount = band.id === 'hockey' ? 1 : 2;
    for (let i = 0; i < labelCount; i += 1) {
      if (!keepDecor()) continue;
      const ty = bandTop + rnd() * (bandBottom - bandTop);
      const maxTx = Math.max(range.min + 10, range.max - 30);
      const tx = range.min + rnd() * (maxTx - range.min);
      const label = refs[refCursor % refs.length] ?? 'R4';
      refCursor += 1;
      labels.push(
        `<text x="${tx.toFixed(0)}" y="${ty.toFixed(0)}" fill="rgba(143,160,179,.45)" font-family="ui-monospace,Menlo,monospace" font-size="9" letter-spacing="1.4">${label}</text>`,
      );
    }
  });

  /* Main route: node to node, with the hockey loop drawn in the sticky frame layer. */
  const firstCore = cores[0];
  if (!firstCore) return;
  const coreCx = firstCore.x;
  routeLaneBoardX = mobile ? MOBILE_ROUTE_X : coreCx;
  const hockeyIndex = cores.findIndex((core) => core.section === 'hockey');
  const routeSpecs: Array<{ d: string; yStart: number; yEnd: number; kind: 'pre' | 'post' | 'full' }> = [];
  preRouteEndBoardY = trackTop + HANDOFF_MARGIN;

  const buildCorePath = (routeCores: Core[], startY: number, endY?: number): string => {
    const cx = routeCores[0]?.x ?? coreCx;
    const lanes = [cx - 22, cx + 22, cx - 12, cx + 30, cx - 26, cx + 16].map((value) =>
      clamp(value, 8, cx + 40),
    );
    let d = `M ${cx.toFixed(1)} ${startY.toFixed(1)}`;
    let current = startY;

    routeCores.forEach((core, index) => {
      const y = core.y;
      if (y - current > 200) {
        const lane = lanes[index % lanes.length] ?? cx;
        const yT = y - 108;
        const off = Math.abs(lane - cx);
        d += ` L ${cx.toFixed(1)} ${yT.toFixed(1)} L ${lane.toFixed(1)} ${(yT + off).toFixed(1)} L ${lane.toFixed(1)} ${(y - 92).toFixed(1)} L ${cx.toFixed(1)} ${(y - 92 + off).toFixed(1)} L ${cx.toFixed(1)} ${y.toFixed(1)}`;
      } else {
        d += ` L ${cx.toFixed(1)} ${y.toFixed(1)}`;
      }
      current = y;
    });

    if (endY !== undefined && endY > current) d += ` L ${cx.toFixed(1)} ${endY.toFixed(1)}`;
    return d;
  };

  const buildMobilePath = (routeCores: Core[], startY: number, continueTo?: number): { d: string; endY: number } => {
    const parts = [`M ${MOBILE_ROUTE_X} ${startY.toFixed(1)}`];
    let currentY = startY;
    routeCores.forEach((core) => {
      const dx = core.x - MOBILE_ROUTE_X;
      parts.push(`L ${MOBILE_ROUTE_X} ${(core.y - dx).toFixed(1)}`);
      parts.push(`L ${core.x.toFixed(1)} ${core.y.toFixed(1)}`);
      parts.push(`L ${MOBILE_ROUTE_X} ${(core.y + dx).toFixed(1)}`);
      currentY = core.y + dx;
    });
    if (continueTo !== undefined && continueTo > currentY) {
      parts.push(`L ${MOBILE_ROUTE_X} ${continueTo.toFixed(1)}`);
      currentY = continueTo;
    }
    return { d: parts.join(' '), endY: currentY };
  };

  if (hockeyIndex >= 0) {
    const hockeyCore = cores[hockeyIndex];
    const preCores = cores.slice(0, hockeyIndex + 1);
    const postCores = cores.slice(hockeyIndex + 1);
    const postStartY = trackBottom - HANDOFF_MARGIN;
    const topBar = document.querySelector<HTMLElement>('.top');
    const topBarBottom = topBar ? Math.max(0, topBar.getBoundingClientRect().bottom) : 0;
    const chipClearance = hockeyCore
      ? Math.ceil(hockeyCore.y + hockeyCore.h / 2 - trackTop + 16)
      : 0;
    const entryMargin = Math.max(HANDOFF_MARGIN, Math.ceil(topBarBottom + 16), chipClearance);
    const preEndBoardY = trackTop + entryMargin;

    if (mobile) {
      const pre = buildMobilePath(preCores, 0, preEndBoardY);
      routeSpecs.push({ d: pre.d, yStart: 0, yEnd: pre.endY, kind: 'pre' });
      preRouteEndBoardY = pre.endY;
      const post = buildMobilePath(postCores, postStartY);
      routeSpecs.push({
        d: `${post.d} L ${MOBILE_ROUTE_X} ${height.toFixed(1)}`,
        yStart: postStartY,
        yEnd: height,
        kind: 'post',
      });
    } else {
      routeSpecs.push({
        d: buildCorePath(preCores, 0, preEndBoardY),
        yStart: 0,
        yEnd: preEndBoardY,
        kind: 'pre',
      });
      preRouteEndBoardY = preEndBoardY;
      routeSpecs.push({
        d: buildCorePath(postCores, postStartY, height),
        yStart: postStartY,
        yEnd: height,
        kind: 'post',
      });
    }
  } else if (mobile) {
    const full = buildMobilePath(cores, 0);
    routeSpecs.push({
      d: `${full.d} L ${MOBILE_ROUTE_X} ${height.toFixed(1)}`,
      yStart: 0,
      yEnd: height,
      kind: 'full',
    });
  } else {
    routeSpecs.push({
      d: buildCorePath(cores, 0, height),
      yStart: 0,
      yEnd: height,
      kind: 'full',
    });
  }

  const routeMarkup = routeSpecs
    .map(
      (_spec, index) =>
        `<path id="routeBase${index}" d="${_spec.d}" ${BASE_STROKE}/>` +
        `<path id="routeLive${index}" d="${_spec.d}" ${LIVE_STROKE}/>`,
    )
    .join('');

  svg.innerHTML =
    `<g>${decor.join('')}</g>` +
    `<g>${pads.join('')}</g>` +
    `<g>${labels.join('')}</g>` +
    routeMarkup;

  routeSegments = [];
  routeSpecs.forEach((spec, index) => {
    const live = svg.querySelector<SVGPathElement>(`#routeLive${index}`);
    if (!live) return;
    const length = live.getTotalLength();
    live.style.strokeDasharray = String(length);
    routeSegments.push({ live, length, yStart: spec.yStart, yEnd: spec.yEnd, kind: spec.kind });
  });

  buildHockeyFrame();
  updateSpine();
}

const panelSizeKey = (panel: HTMLElement): string => {
  const rect = panel.getBoundingClientRect();
  return `${rect.width.toFixed(1)}x${rect.height.toFixed(1)}`;
};

const cleanupFrameObserver = (): void => {
  if (frameResizeObserver) {
    frameResizeObserver.disconnect();
    frameResizeObserver = null;
  }
  observedPanel = null;
  if (frameObserverFrame) {
    window.cancelAnimationFrame(frameObserverFrame);
    frameObserverFrame = 0;
  }
};

function bindFrameObserverLifecycle(): void {
  if (frameObserverLifecycleBound) return;
  frameObserverLifecycleBound = true;
  window.addEventListener('pagehide', (event) => {
    if (!event.persisted) cleanupFrameObserver();
  });
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    const panel = document.getElementById('tlPanel');
    if (panel) ensureFrameObserver(panel);
    buildHockeyFrame();
  });
}

const ensureFrameObserver = (panel: HTMLElement): void => {
  if (typeof ResizeObserver === 'undefined') return;
  if (!frameResizeObserver) {
    frameResizeObserver = new ResizeObserver(() => {
      const currentPanel = document.getElementById('tlPanel');
      if (!currentPanel) return;
      if (panelSizeKey(currentPanel) === lastPanelSizeKey) return;
      if (frameObserverFrame) return;
      frameObserverFrame = window.requestAnimationFrame(() => {
        frameObserverFrame = 0;
        const activePanel = document.getElementById('tlPanel');
        if (!activePanel) return;
        if (panelSizeKey(activePanel) === lastPanelSizeKey) return;
        buildHockeyFrame();
      });
    });
    bindFrameObserverLifecycle();
  }
  if (observedPanel !== panel) {
    if (observedPanel) frameResizeObserver.unobserve(observedPanel);
    frameResizeObserver.observe(panel);
    observedPanel = panel;
  }
};

export function buildHockeyFrame(): void {
  const panel = document.getElementById('tlPanel');
  const svg = document.getElementById('tlFrame') as SVGSVGElement | null;
  const pulse = document.getElementById('tlPulse');
  const stage = svg?.parentElement as HTMLElement | null;
  const board = document.querySelector<HTMLElement>('.board-inner');
  frameLength = 0;
  if (!svg || !pulse) return;
  if (!panel || !stage || !board) return;

  const width = stage.clientWidth;
  const height = stage.clientHeight;
  if (width <= 0 || height <= 0) return;

  const stageRect = stage.getBoundingClientRect();
  const panelRect = panel.getBoundingClientRect();
  const boardRect = board.getBoundingClientRect();
  const panelLeft = panelRect.left - stageRect.left;
  const panelTop = panelRect.top - stageRect.top;
  const panelWidth = panelRect.width;
  const panelHeight = panelRect.height;
  lastPanelSizeKey = `${panelWidth.toFixed(1)}x${panelHeight.toFixed(1)}`;
  ensureFrameObserver(panel);
  const style = getComputedStyle(panel);
  const parsedInset = Number.parseFloat(style.getPropertyValue('--tl-frame-inset'));
  const inset = Math.min(
    Number.isFinite(parsedInset) ? parsedInset : FRAME_INSET,
    panelWidth / 4,
    panelHeight / 4,
  );
  const corner = Math.min(FRAME_CORNER, (panelWidth - 2 * inset) / 4, (panelHeight - 2 * inset) / 4);
  const left = panelLeft + inset;
  const right = panelLeft + panelWidth - inset;
  const top = panelTop + inset;
  const bottom = panelTop + panelHeight - inset;
  const laneX = routeLaneBoardX - (stageRect.left - boardRect.left);
  const deltaX = Math.max(0, left - laneX);
  const tlLeftY = top + corner;
  const blLeftY = bottom - corner;

  const entryStageY = clamp(preRouteEndBoardY - trackTopBoard, 0, Math.max(0, height - 1));
  const exitStageY = Math.max(0, height - HANDOFF_MARGIN);

  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));

  let entryLead = '';
  const entryDy = tlLeftY - entryStageY;
  if (deltaX <= 0 || entryDy <= 0) {
    entryLead = ` L ${left.toFixed(1)} ${tlLeftY.toFixed(1)}`;
  } else if (entryDy >= deltaX) {
    entryLead =
      ` L ${laneX.toFixed(1)} ${(tlLeftY - deltaX).toFixed(1)}` +
      ` L ${left.toFixed(1)} ${tlLeftY.toFixed(1)}`;
  } else {
    entryLead =
      ` L ${(laneX + entryDy).toFixed(1)} ${tlLeftY.toFixed(1)}` +
      ` L ${left.toFixed(1)} ${tlLeftY.toFixed(1)}`;
  }

  const frameTail =
    ` L ${(left + corner).toFixed(1)} ${top.toFixed(1)}` +
    ` L ${(right - corner).toFixed(1)} ${top.toFixed(1)}` +
    ` L ${right.toFixed(1)} ${(top + corner).toFixed(1)}` +
    ` L ${right.toFixed(1)} ${(bottom - corner).toFixed(1)}` +
    ` L ${(right - corner).toFixed(1)} ${bottom.toFixed(1)}` +
    ` L ${(left + corner).toFixed(1)} ${bottom.toFixed(1)}` +
    ` L ${left.toFixed(1)} ${blLeftY.toFixed(1)}`;

  const exitY = blLeftY + deltaX;
  let exitLead = '';
  if (exitStageY >= blLeftY) {
    if (exitY <= exitStageY) {
      exitLead = ` L ${laneX.toFixed(1)} ${exitY.toFixed(1)} L ${laneX.toFixed(1)} ${exitStageY.toFixed(1)}`;
    } else {
      exitLead = ` L ${laneX.toFixed(1)} ${blLeftY.toFixed(1)} L ${laneX.toFixed(1)} ${exitStageY.toFixed(1)}`;
    }
  } else {
    exitLead = ` L ${laneX.toFixed(1)} ${exitStageY.toFixed(1)}`;
  }

  const tail = `${entryLead}${frameTail}${exitLead}`;
  const baseRoute = `M ${laneX.toFixed(1)} ${entryStageY.toFixed(1)}${tail} L ${laneX.toFixed(1)} ${height.toFixed(1)}`;
  const liveRoute = `M ${laneX.toFixed(1)} ${entryStageY.toFixed(1)}${tail}`;

  svg.innerHTML =
    `<path id="tlFrameBase" d="${baseRoute}" ${BASE_STROKE}/>` +
    `<path id="tlFrameLive" d="${liveRoute}" ${LIVE_STROKE}/>`;

  const live = svg.querySelector<SVGPathElement>('#tlFrameLive');
  if (!live) return;
  frameLength = live.getTotalLength();
  live.style.strokeDasharray = String(frameLength);
  updateHockeyFrame(lastHockeyProgress);
}

export function updateHockeyFrame(progress: number): void {
  lastHockeyProgress = clamp(progress, 0, 1);
  const svg = document.getElementById('tlFrame') as SVGSVGElement | null;
  const live = svg?.querySelector<SVGPathElement>('#tlFrameLive');
  const pulse = document.getElementById('tlPulse');
  if (!live || !frameLength || !pulse) return;

  live.style.strokeDashoffset = String(frameLength * (1 - lastHockeyProgress));
  const { pinned } = getHockeyScrollState();
  if (!pinned || prefersReducedMotion()) {
    pulse.style.opacity = '0';
    return;
  }

  const point = live.getPointAtLength(frameLength * lastHockeyProgress);
  pulse.style.transform = `translate(${(point.x - 5.5).toFixed(1)}px, ${(point.y - 5.5).toFixed(1)}px)`;
  pulse.style.opacity = '1';
}

export function updateSpine(): void {
  const board = document.querySelector<HTMLElement>('.board-inner');
  const pulse = document.getElementById('pulse');
  if (!board || !pulse || routeSegments.length === 0) return;

  const rect = board.getBoundingClientRect();
  const vh = window.innerHeight;
  const centerY = vh * 0.5 - rect.top;
  const hockeyState = getHockeyScrollState();
  const pinned = hockeyState.pinned;
  const beforeHockey = hockeyState.before;
  const afterHockey = hockeyState.after;
  const pre = routeSegments.find((segment) => segment.kind === 'pre');
  const post = routeSegments.find((segment) => segment.kind === 'post');
  const full = routeSegments.find((segment) => segment.kind === 'full');
  const apply = (segment: RouteSegment, progress: number) => {
    segment.live.style.strokeDashoffset = String(segment.length * (1 - progress));
  };
  let activeSegment: RouteSegment | undefined;
  let activeProgress = 0;

  if (pre && post) {
    const pinStartCenterY = trackTopBoard - hockeyState.stickyTop + vh / 2;
    const preProgress = clamp(centerY / Math.max(1, pinStartCenterY), 0, 1);
    const postBaseCenterY = trackBottomBoard - hockeyState.stageHeight - hockeyState.stickyTop + vh / 2;
    const postProgress = clamp(
      (centerY - postBaseCenterY) / Math.max(1, boardHeight - postBaseCenterY),
      0,
      1,
    );
    apply(pre, pinned || afterHockey ? 1 : preProgress);
    apply(post, pinned || beforeHockey ? 0 : postProgress);

    if (!pinned) {
      if (afterHockey) {
        activeSegment = post;
        activeProgress = postProgress;
      } else if (beforeHockey) {
        activeSegment = pre;
        activeProgress = preProgress;
      } else if (centerY <= pre.yEnd) {
        activeSegment = pre;
        activeProgress = preProgress;
      } else {
        activeSegment = post;
        activeProgress = postProgress;
      }
    }
  } else if (full) {
    const span = full.yEnd - full.yStart;
    activeProgress = span > 0 ? clamp((centerY - full.yStart) / span, 0, 1) : centerY >= full.yEnd ? 1 : 0;
    apply(full, activeProgress);
    activeSegment = full;
  }

  if (!activeSegment || pinned || prefersReducedMotion()) {
    pulse.style.opacity = '0';
    return;
  }

  const point = activeSegment.live.getPointAtLength(activeSegment.length * activeProgress);
  pulse.style.transform = `translate(${(point.x - 5.5).toFixed(1)}px, ${(point.y - 5.5).toFixed(1)}px)`;
  pulse.style.opacity = '1';
}

/**
 * Renders the demo seed's Vehicle photos (apps/api/demo/photos/*.jpg): flat illustrations of each demo
 * Vehicle, drawn here as SVG and rendered to JPEG with Playwright's Chromium, so the repo holds no photo
 * it has no right to. Two per Vehicle: `<slug>-1.jpg` outdoors, `<slug>-2.jpg` in a studio, facing the
 * other way. Deterministic: re-running gives the same pictures.
 *
 *     pnpm --filter @cardealer/web media:photos
 *
 * The list below must match the Vehicles in apps/api/src/cli/demo-marketplace.ts (the seed's tests check
 * every photo it uses exists).
 */
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

type Body = "SEDAN" | "HATCHBACK" | "SUV" | "PICKUP";
type Scene = "day" | "dusk" | "studio";

interface VehiclePicture {
  slug: string;
  body: Body;
  paint: string;
  /** The outdoor photo's light. */
  outdoors: Exclude<Scene, "studio">;
}

const PAINT = {
  silver: "#b9c0c8",
  white: "#f1f1ec",
  blue: "#2f5d9e",
  red: "#b3242b",
  grey: "#6b7079",
  black: "#25282d",
  navy: "#1f2f4a",
  champagne: "#c9b68e",
  green: "#2f6b4f",
  maroon: "#6e1f2a",
};

export const PICTURES: VehiclePicture[] = [
  // Active and Scheduled Auctions
  { slug: "corolla-2019", body: "SEDAN", paint: PAINT.silver, outdoors: "day" },
  { slug: "rav4-2017", body: "SUV", paint: PAINT.white, outdoors: "day" },
  { slug: "civic-2020", body: "SEDAN", paint: PAINT.blue, outdoors: "dusk" },
  { slug: "hilux-2016", body: "PICKUP", paint: PAINT.white, outdoors: "day" },
  { slug: "elantra-2018", body: "SEDAN", paint: PAINT.red, outdoors: "day" },
  { slug: "sportage-2021", body: "SUV", paint: PAINT.grey, outdoors: "dusk" },
  { slug: "camry-2015", body: "SEDAN", paint: PAINT.black, outdoors: "day" },
  { slug: "c300-2014", body: "SEDAN", paint: PAINT.navy, outdoors: "dusk" },
  { slug: "ranger-2018", body: "PICKUP", paint: PAINT.grey, outdoors: "day" },
  { slug: "golf-2016", body: "HATCHBACK", paint: PAINT.red, outdoors: "day" },
  { slug: "prado-2022", body: "SUV", paint: PAINT.black, outdoors: "dusk" },
  // Closed Auctions
  { slug: "corolla-2018-a", body: "SEDAN", paint: PAINT.white, outdoors: "day" },
  { slug: "corolla-2017", body: "SEDAN", paint: PAINT.champagne, outdoors: "day" },
  { slug: "corolla-2019-b", body: "SEDAN", paint: PAINT.grey, outdoors: "dusk" },
  { slug: "corolla-2018-b", body: "SEDAN", paint: PAINT.silver, outdoors: "day" },
  { slug: "corolla-2016", body: "SEDAN", paint: PAINT.maroon, outdoors: "day" },
  { slug: "corolla-2020", body: "SEDAN", paint: PAINT.blue, outdoors: "dusk" },
  { slug: "corolla-2018-c", body: "SEDAN", paint: PAINT.black, outdoors: "day" },
  { slug: "crv-2017", body: "SUV", paint: PAINT.green, outdoors: "day" },
  { slug: "hilux-2015", body: "PICKUP", paint: PAINT.silver, outdoors: "dusk" },
  { slug: "tucson-2014", body: "SUV", paint: PAINT.red, outdoors: "day" },
];

const WIDTH = 1200;
const HEIGHT = 800;
const GROUND = 668;

interface Shape {
  body: string;
  glass: string;
  /** Pillars between the windows: x, top, bottom. */
  pillars: Array<[number, number, number]>;
  wheels: [number, number];
  radius: number;
  /** Door seams: x, top, bottom. */
  seams: Array<[number, number, number]>;
  handles: Array<[number, number]>;
  mirror: [number, number];
  headlight: string;
  taillight: string;
  shoulder: number;
  /** Lowest point of the body. */
  sill: number;
  extras?: string;
}

const SHAPES: Record<Body, Shape> = {
  SEDAN: {
    body: "M 160 602 L 150 540 Q 152 472 205 456 L 345 442 Q 420 348 505 330 L 688 328 Q 748 332 805 412 Q 826 442 876 450 L 1010 470 Q 1056 482 1058 532 L 1052 602 Z",
    glass: "M 378 440 Q 438 362 510 346 L 684 344 Q 730 350 780 432 Z",
    pillars: [[596, 344, 438]],
    wheels: [330, 868],
    radius: 66,
    seams: [[605, 440, 588], [420, 446, 586], [776, 440, 586]],
    handles: [[545, 474], [730, 470]],
    mirror: [792, 430],
    headlight: "M 1000 478 L 1046 488 Q 1052 500 1044 506 L 998 498 Z",
    taillight: "M 152 478 L 196 470 L 198 494 L 151 500 Z",
    shoulder: 486,
    sill: 602,
  },
  HATCHBACK: {
    body: "M 196 602 L 188 522 Q 190 452 228 420 Q 300 342 384 330 L 640 328 Q 702 334 772 410 Q 792 440 842 450 L 990 470 Q 1036 482 1038 532 L 1032 602 Z",
    glass: "M 252 426 Q 312 356 388 346 L 634 344 Q 684 350 748 430 Z",
    pillars: [[540, 344, 432]],
    wheels: [338, 856],
    radius: 64,
    seams: [[550, 434, 588], [772, 438, 586]],
    handles: [[490, 470], [690, 468]],
    mirror: [760, 428],
    headlight: "M 980 478 L 1026 488 Q 1032 500 1024 506 L 978 498 Z",
    taillight: "M 190 440 L 222 436 L 222 482 L 189 486 Z",
    shoulder: 484,
    sill: 602,
  },
  SUV: {
    body: "M 160 612 L 150 520 Q 150 400 190 336 Q 206 300 252 296 L 720 294 Q 762 298 822 382 Q 842 412 892 422 L 1020 442 Q 1058 452 1060 512 L 1055 612 Z",
    glass: "M 206 414 Q 210 334 258 314 L 714 312 Q 746 318 796 404 L 796 414 Z",
    pillars: [[462, 312, 414], [640, 312, 414]],
    wheels: [338, 872],
    radius: 74,
    seams: [[470, 418, 594], [648, 418, 594]],
    handles: [[410, 452], [590, 452]],
    mirror: [806, 408],
    headlight: "M 1008 462 L 1050 470 Q 1058 486 1050 494 L 1006 486 Z",
    taillight: "M 152 430 L 182 426 L 184 484 L 151 488 Z",
    shoulder: 464,
    sill: 612,
    extras: `<path d="M 262 288 L 708 286" stroke="#1d1f23" stroke-width="7" stroke-linecap="round"/>`,
  },
  PICKUP: {
    body: "M 150 612 L 146 452 L 482 448 L 490 330 Q 494 300 527 298 L 702 296 Q 738 300 802 390 Q 822 418 872 426 L 1020 446 Q 1058 456 1060 516 L 1055 612 Z",
    glass: "M 508 420 L 512 336 Q 516 316 537 314 L 697 313 Q 727 318 782 404 L 782 420 Z",
    pillars: [[640, 313, 420]],
    wheels: [322, 882],
    radius: 74,
    seams: [[484, 450, 596], [648, 424, 596], [786, 424, 596]],
    handles: [[600, 456], [760, 456]],
    mirror: [790, 410],
    headlight: "M 1008 466 L 1050 474 Q 1058 490 1050 498 L 1006 490 Z",
    taillight: "M 148 462 L 172 460 L 172 510 L 147 512 Z",
    shoulder: 470,
    sill: 612,
    extras: `<path d="M 150 452 L 482 448" stroke="rgba(255,255,255,0.35)" stroke-width="4"/>`,
  },
};

function shade(hex: string, amount: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (shift: number) => {
    const c = (value >> shift) & 0xff;
    const next = amount < 0 ? c * (1 + amount) : c + (255 - c) * amount;
    return Math.round(Math.min(255, Math.max(0, next)));
  };
  return `rgb(${channel(16)},${channel(8)},${channel(0)})`;
}

function wheel(cx: number, r: number, id: string): string {
  const cy = GROUND - r;
  const spokes = Array.from({ length: 5 }, (_, i) => {
    const angle = i * 72;
    return `<rect x="${cx - r * 0.07}" y="${cy - r * 0.55}" width="${r * 0.14}" height="${r * 0.48}" rx="${r * 0.05}" fill="url(#rim-${id})" transform="rotate(${angle} ${cx} ${cy})"/>`;
  }).join("");
  return `
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="#16181b"/>
    <circle cx="${cx}" cy="${cy}" r="${r - 6}" fill="none" stroke="#2c2f34" stroke-width="3"/>
    <circle cx="${cx}" cy="${cy}" r="${r * 0.62}" fill="#3a3e44"/>
    <circle cx="${cx}" cy="${cy}" r="${r * 0.58}" fill="#24272b"/>
    ${spokes}
    <circle cx="${cx}" cy="${cy}" r="${r * 0.16}" fill="url(#rim-${id})"/>
    <circle cx="${cx}" cy="${cy}" r="${r * 0.06}" fill="#5b6067"/>`;
}

function car(body: Body, paint: string, id: string): string {
  const shape = SHAPES[body];
  const [rear, front] = shape.wheels;
  const arch = (cx: number) => `<circle cx="${cx}" cy="${GROUND - shape.radius}" r="${shape.radius + 11}" fill="#121315"/>`;
  return `
  <defs>
    <linearGradient id="paint-${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${shade(paint, 0.35)}"/>
      <stop offset="0.45" stop-color="${paint}"/>
      <stop offset="1" stop-color="${shade(paint, -0.38)}"/>
    </linearGradient>
    <linearGradient id="glass-${id}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#5d7287"/>
      <stop offset="0.55" stop-color="#1f2b38"/>
      <stop offset="1" stop-color="#121a22"/>
    </linearGradient>
    <linearGradient id="rim-${id}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f1f3f5"/>
      <stop offset="1" stop-color="#8d939b"/>
    </linearGradient>
    <clipPath id="body-${id}"><path d="${shape.body}"/></clipPath>
  </defs>
  <ellipse cx="${(rear + front) / 2}" cy="${GROUND + 4}" rx="${(front - rear) / 2 + 150}" ry="18" fill="rgba(0,0,0,0.35)"/>
  <path d="${shape.body}" fill="url(#paint-${id})"/>
  <g clip-path="url(#body-${id})">
    <rect x="0" y="${shape.sill - 30}" width="${WIDTH}" height="40" fill="${shade(paint, -0.55)}" opacity="0.55"/>
    <rect x="0" y="${shape.shoulder - 3}" width="${WIDTH}" height="4" fill="rgba(255,255,255,0.35)"/>
    ${arch(rear)}${arch(front)}
  </g>
  <path d="${shape.glass}" fill="url(#glass-${id})"/>
  <path d="${shape.glass}" fill="none" stroke="${shade(paint, -0.5)}" stroke-width="5"/>
  <path d="${shape.glass}" fill="rgba(255,255,255,0.08)" clip-path="inset(0 50% 0 0)"/>
  ${shape.pillars.map(([x, top, bottom]) => `<rect x="${x - 8}" y="${top}" width="16" height="${bottom - top}" fill="${shade(paint, -0.25)}"/>`).join("")}
  ${shape.seams.map(([x, top, bottom]) => `<line x1="${x}" y1="${top}" x2="${x - 2}" y2="${bottom}" stroke="${shade(paint, -0.45)}" stroke-width="2.5"/>`).join("")}
  ${shape.handles.map(([x, y]) => `<rect x="${x}" y="${y}" width="34" height="8" rx="4" fill="${shade(paint, -0.4)}"/>`).join("")}
  <path d="M ${shape.mirror[0]} ${shape.mirror[1]} l 26 -8 q 8 6 0 18 l -24 4 z" fill="${shade(paint, -0.3)}"/>
  <path d="${shape.headlight}" fill="#fdf6d8" stroke="#8b8f96" stroke-width="2"/>
  <path d="${shape.taillight}" fill="#c3202a" stroke="#6c1016" stroke-width="2"/>
  ${shape.extras ?? ""}
  ${wheel(rear, shape.radius, id)}
  ${wheel(front, shape.radius, id)}`;
}

function palm(x: number, height: number, colour: string): string {
  const top = 470 - height;
  const fronds = [-70, -35, 0, 35, 70, 110, -110]
    .map((angle) => `<ellipse cx="${x}" cy="${top - 34}" rx="10" ry="46" fill="${colour}" transform="rotate(${angle} ${x} ${top})"/>`)
    .join("");
  return `<path d="M ${x - 6} 472 Q ${x + 10} ${(472 + top) / 2} ${x} ${top}" stroke="${colour}" stroke-width="10" fill="none"/>${fronds}`;
}

function scene(kind: Scene): string {
  if (kind === "studio") {
    return `
    <defs>
      <radialGradient id="wall" cx="0.5" cy="0.35" r="0.8">
        <stop offset="0" stop-color="#fafbfc"/><stop offset="1" stop-color="#c4c8ce"/>
      </radialGradient>
      <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#d9dce1"/><stop offset="1" stop-color="#a9aeb6"/>
      </linearGradient>
    </defs>
    <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#wall)"/>
    <path d="M 0 560 Q ${WIDTH / 2} 530 ${WIDTH} 560 L ${WIDTH} ${HEIGHT} L 0 ${HEIGHT} Z" fill="url(#floor)"/>`;
  }
  const day = kind === "day";
  const sky = day ? ["#7fbaf5", "#e6f2fd"] : ["#3f2f63", "#f59e62"];
  const buildings = day ? "#c3d0dd" : "#3b3152";
  const near = day ? "#6f8c78" : "#2a2238";
  const skyline = [
    [40, 140, 120], [170, 90, 200], [270, 160, 150], [440, 110, 230], [560, 140, 120], [710, 100, 260], [820, 150, 170], [980, 120, 210], [1110, 100, 140],
  ]
    .map(([x, w, h]) => `<rect x="${x}" y="${470 - (h ?? 0)}" width="${w}" height="${h}" fill="${buildings}"/>`)
    .join("");
  return `
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/>
      </linearGradient>
      <linearGradient id="road" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${day ? "#6a6d73" : "#45434d"}"/><stop offset="1" stop-color="${day ? "#3e4046" : "#25242b"}"/>
      </linearGradient>
    </defs>
    <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#sky)"/>
    ${day ? `<circle cx="1010" cy="120" r="46" fill="#fff8d6" opacity="0.9"/>` : `<circle cx="210" cy="400" r="70" fill="#ffd08a" opacity="0.8"/>`}
    ${skyline}
    ${palm(120, 170, near)}${palm(1080, 200, near)}${palm(640, 140, near)}
    <rect y="470" width="${WIDTH}" height="80" fill="${day ? "#d8d2c4" : "#5b5466"}"/>
    <rect y="545" width="${WIDTH}" height="14" fill="${day ? "#b9b2a3" : "#4a4455"}"/>
    <rect y="559" width="${WIDTH}" height="${HEIGHT - 559}" fill="url(#road)"/>
    ${Array.from({ length: 7 }, (_, i) => `<rect x="${i * 190 + 20}" y="752" width="110" height="10" fill="rgba(255,255,255,0.75)"/>`).join("")}`;
}

function picture(vehicle: VehiclePicture, kind: Scene, mirrored: boolean): string {
  const id = `${vehicle.slug}-${kind}`;
  const flip = mirrored ? `transform="translate(${WIDTH} 0) scale(-1 1)"` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
    ${scene(kind)}
    <g ${flip}>${car(vehicle.body, vehicle.paint, id)}</g>
    <text x="${WIDTH - 24}" y="${HEIGHT - 22}" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="18" fill="rgba(255,255,255,0.8)">Illustration</text>
  </svg>`;
}

const out = fileURLToPath(new URL("../../api/demo/photos/", import.meta.url));
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
for (const vehicle of PICTURES) {
  for (const [index, kind, mirrored] of [[1, vehicle.outdoors, false], [2, "studio", true]] as const) {
    await page.setContent(`<html><body style="margin:0">${picture(vehicle, kind, mirrored)}</body></html>`);
    await page.screenshot({ path: `${out}${vehicle.slug}-${index}.jpg`, type: "jpeg", quality: 80 });
  }
}
await browser.close();
process.stdout.write(`Rendered ${PICTURES.length * 2} photos into ${out}\n`);

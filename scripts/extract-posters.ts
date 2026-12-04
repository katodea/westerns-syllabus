import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

interface Movie {
  id: string;
  title: string;
  year: number;
  director: string;
  slide: string;
  row: number;
  col: number;
}

interface Era {
  id: string;
  name: string;
  color: string;
  layout: string;
  movies: Movie[];
}

interface Syllabus {
  title: string;
  subtitle: string;
  eras: Era[];
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const ROOT = path.resolve(import.meta.dirname, '..');
const REF_DIR = path.join(ROOT, 'reference-images');
const SYLLABUS_PATH = path.join(ROOT, 'data', 'syllabus.json');
const OUT_DIR = path.join(ROOT, 'site', 'posters');

function colorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  return Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2);
}

function findRuns(mask: boolean[], minLength: number): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  let start = -1;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] && start === -1) {
      start = i;
    } else if (!mask[i] && start !== -1) {
      if (i - start >= minLength) {
        runs.push([start, i - 1]);
      }
      start = -1;
    }
  }
  if (start !== -1 && mask.length - start >= minLength) {
    runs.push([start, mask.length - 1]);
  }
  return runs;
}

async function detectSlideGrid(slideFile: string): Promise<Box[][]> {
  const imgPath = path.join(REF_DIR, slideFile);
  const { data, info } = await sharp(imgPath)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;

  // Sample solid background color from the left margin at vertical midpoint
  const sampleIdx = (Math.floor(height / 2) * width + 6) * channels;
  const bgR = data[sampleIdx];
  const bgG = data[sampleIdx + 1];
  const bgB = data[sampleIdx + 2];

  const threshold = 24;

  // 1. Find vertical poster row bands (each poster is >= 240px tall; captions & marquee are < 60px)
  const rowActive: boolean[] = new Array(height).fill(false);
  for (let y = 0; y < height; y++) {
    let nonBg = 0;
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * channels;
      if (colorDist(data[idx], data[idx + 1], data[idx + 2], bgR, bgG, bgB) > threshold) {
        nonBg++;
      }
    }
    rowActive[y] = nonBg / width > 0.35;
  }

  const rowBands = findRuns(rowActive, 220);

  // 2. Within each row band, find horizontal poster column spans
  const grid: Box[][] = [];
  for (const [y0, y1] of rowBands) {
    const bandHeight = y1 - y0 + 1;
    const colActive: boolean[] = new Array(width).fill(false);
    for (let x = 0; x < width; x++) {
      let nonBg = 0;
      for (let y = y0; y <= y1; y++) {
        const idx = (y * width + x) * channels;
        if (colorDist(data[idx], data[idx + 1], data[idx + 2], bgR, bgG, bgB) > threshold) {
          nonBg++;
        }
      }
      colActive[x] = nonBg / bandHeight > 0.4;
    }

    const colSpans = findRuns(colActive, 180);

    // Refine each poster's exact top/bottom tightly within the row band
    const boxes: Box[] = colSpans.map(([x0, x1]) => {
      const colWidth = x1 - x0 + 1;
      let top = y0;
      let bottom = y1;

      while (top < bottom) {
        let nonBg = 0;
        for (let x = x0; x <= x1; x++) {
          const idx = (top * width + x) * channels;
          if (colorDist(data[idx], data[idx + 1], data[idx + 2], bgR, bgG, bgB) > threshold) {
            nonBg++;
          }
        }
        if (nonBg / colWidth > 0.5) break;
        top++;
      }

      while (bottom > top) {
        let nonBg = 0;
        for (let x = x0; x <= x1; x++) {
          const idx = (bottom * width + x) * channels;
          if (colorDist(data[idx], data[idx + 1], data[idx + 2], bgR, bgG, bgB) > threshold) {
            nonBg++;
          }
        }
        if (nonBg / colWidth > 0.5) break;
        bottom--;
      }

      // Trim 1px inward on each edge to eliminate any anti-aliased colored border bleed
      const inset = 1;
      return {
        left: x0 + inset,
        top: top + inset,
        width: x1 - x0 + 1 - inset * 2,
        height: bottom - top + 1 - inset * 2,
      };
    });

    grid.push(boxes);
  }

  return grid;
}

async function main() {
  const syllabus: Syllabus = JSON.parse(await fs.readFile(SYLLABUS_PATH, 'utf8'));
  await fs.mkdir(OUT_DIR, { recursive: true });

  const allMovies = syllabus.eras.flatMap((era) => era.movies);
  const slides = [...new Set(allMovies.map((m) => m.slide))];

  const slideGrids = new Map<string, Box[][]>();
  for (const slide of slides) {
    const grid = await detectSlideGrid(slide);
    slideGrids.set(slide, grid);
    const counts = grid.map((r) => r.length).join(', ');
    console.log(`${slide}: detected ${grid.length} rows (${counts} posters)`);
  }

  let extracted = 0;
  for (const movie of allMovies) {
    const grid = slideGrids.get(movie.slide);
    const box = grid?.[movie.row]?.[movie.col];
    if (!box) {
      throw new Error(
        `Missing bounding box for "${movie.title}" (${movie.slide} row=${movie.row} col=${movie.col})`
      );
    }

    const outPath = path.join(OUT_DIR, `${movie.id}.webp`);
    await sharp(path.join(REF_DIR, movie.slide))
      .extract(box)
      .webp({ quality: 90 })
      .toFile(outPath);

    extracted++;
  }

  console.log(`\nSuccessfully extracted ${extracted} posters to ${path.relative(ROOT, OUT_DIR)}/`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

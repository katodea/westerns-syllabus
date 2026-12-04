import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

interface Movie {
  id: string;
  title: string;
  year: number;
  director: string;
  tmdbPoster?: string;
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

interface TmdbSearchResult {
  id: number;
  title: string;
  original_title: string;
  release_date?: string;
  poster_path?: string | null;
  popularity: number;
}

const ROOT = path.resolve(import.meta.dirname, '..');
const SYLLABUS_PATH = path.join(ROOT, 'data', 'syllabus.json');
const OVERRIDE_DIR = path.join(ROOT, 'posters-override');
const OUT_DIR = path.join(ROOT, 'site', 'posters');

const TOKEN = process.env.TMDB_TOKEN?.trim();
if (!TOKEN) {
  console.error('Missing TMDB_TOKEN environment variable. Run via `npm run fetch:posters`.');
  process.exit(1);
}

// Search aliases for titles whose primary TMDB listing differs slightly
const SEARCH_ALIASES: Record<string, string[]> = {
  '40-guns-1957': ['Forty Guns', '40 Guns'],
  'duck-you-sucker-1971': ['Duck, You Sucker', 'A Fistful of Dynamite'],
  'a-girl-is-a-gun-1971': ['Une aventure de Billy le Kid', 'A Girl Is a Gun'],
  'le-vent-dest-1970': ['Wind from the East', "Le Vent d'est"],
  'the-good-the-bad-and-the-ugly-1966': ['The Good, the Bad and the Ugly'],
};

async function tmdbGet<T>(endpoint: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(`https://api.themoviedb.org/3${endpoint}`);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`TMDB ${endpoint} failed (${res.status} ${res.statusText})`);
  }
  return res.json() as Promise<T>;
}

function normalize(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function directorMatches(expected: string, tmdbDirectors: string[]): boolean {
  const expectedWords = normalize(expected)
    .split(' ')
    .filter((w) => w.length > 2);
  const normDirs = tmdbDirectors.map(normalize);
  return normDirs.some((d) => expectedWords.some((w) => d.includes(w)));
}

async function getDirectors(tmdbId: number): Promise<string[]> {
  const credits = await tmdbGet<{ crew: Array<{ job: string; name: string }> }>(
    `/movie/${tmdbId}/credits`
  );
  return credits.crew.filter((c) => c.job === 'Director').map((c) => c.name);
}

async function findTmdbMovie(movie: Movie): Promise<{
  match: TmdbSearchResult;
  directors: string[];
}> {
  const queries = SEARCH_ALIASES[movie.id] ?? [movie.title];

  for (const query of queries) {
    // Try exact year first, then broader search for +/- 1 year festival discrepancies
    const searches = [
      await tmdbGet<{ results: TmdbSearchResult[] }>('/search/movie', {
        query,
        primary_release_year: String(movie.year),
        include_adult: 'false',
      }),
      await tmdbGet<{ results: TmdbSearchResult[] }>('/search/movie', {
        query,
        include_adult: 'false',
      }),
    ];

    const seen = new Set<number>();
    const candidates: TmdbSearchResult[] = [];
    for (const s of searches) {
      for (const r of s.results) {
        if (!seen.has(r.id) && r.poster_path) {
          seen.add(r.id);
          const relYear = r.release_date ? Number(r.release_date.slice(0, 4)) : 0;
          if (!relYear || Math.abs(relYear - movie.year) <= 2) {
            candidates.push(r);
          }
        }
      }
    }

    for (const candidate of candidates.slice(0, 6)) {
      const directors = await getDirectors(candidate.id);
      if (directorMatches(movie.director, directors)) {
        return { match: candidate, directors };
      }
    }
  }

  throw new Error(`Could not find verified TMDB match for "${movie.title}" (${movie.year}, Dir. ${movie.director})`);
}

async function findOverrideFile(id: string): Promise<string | null> {
  for (const ext of ['.webp', '.jpg', '.jpeg', '.png']) {
    const candidate = path.join(OVERRIDE_DIR, `${id}${ext}`);
    try {
      await fs.access(candidate);
      return candidate;
    } catch {}
  }
  return null;
}

async function main() {
  const syllabus: Syllabus = JSON.parse(await fs.readFile(SYLLABUS_PATH, 'utf8'));
  await fs.mkdir(OUT_DIR, { recursive: true });

  const filterIds = new Set(process.argv.slice(2));
  const allMovies = syllabus.eras
    .flatMap((era) => era.movies)
    .filter((m) => filterIds.size === 0 || filterIds.has(m.id));
  let fetched = 0;
  let overridden = 0;

  for (const movie of allMovies) {
    const outPath = path.join(OUT_DIR, `${movie.id}.webp`);
    const override = await findOverrideFile(movie.id);

    if (override) {
      await sharp(override)
        .resize(600, 900, { fit: 'cover', position: 'centre' })
        .webp({ quality: 88 })
        .toFile(outPath);
      overridden++;
      console.log(`[override] ${movie.id} <- ${path.basename(override)}`);
      continue;
    }

    let posterPath = movie.tmdbPoster;
    let label = 'pinned TMDB poster';
    if (!posterPath) {
      const { match, directors } = await findTmdbMovie(movie);
      posterPath = match.poster_path!;
      const relYear = match.release_date?.slice(0, 4) ?? '?';
      label = `TMDB #${match.id} "${match.title}" (${relYear}, Dir. ${directors.join(', ')})`;
    }

    const imgUrl = `https://image.tmdb.org/t/p/w780${posterPath}`;
    const imgRes = await fetch(imgUrl);
    if (!imgRes.ok) {
      throw new Error(`Failed downloading poster for ${movie.id} (${imgRes.status})`);
    }
    const buf = Buffer.from(await imgRes.arrayBuffer());

    await sharp(buf)
      .resize(600, 900, { fit: 'cover', position: 'centre' })
      .webp({ quality: 88 })
      .toFile(outPath);

    fetched++;
    console.log(`[${String(fetched).padStart(2, '0')}/${allMovies.length}] ${movie.title} (${movie.year}) -> ${label}`);
  }

  console.log(`\nDone: ${fetched} fetched from TMDB, ${overridden} local overrides -> site/posters/`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

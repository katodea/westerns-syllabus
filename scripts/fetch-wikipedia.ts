import fs from 'node:fs/promises';
import path from 'node:path';

interface Movie {
  id: string;
  title: string;
  year: number;
  director: string;
  slide: string;
  row: number;
  col: number;
  wikipedia?: string;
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
  release_date?: string;
}

const ROOT = path.resolve(import.meta.dirname, '..');
const SYLLABUS_PATH = path.join(ROOT, 'data', 'syllabus.json');

const TOKEN = process.env.TMDB_TOKEN?.trim();
if (!TOKEN) {
  console.error('Missing TMDB_TOKEN environment variable. Run via `npm run fetch:wikipedia`.');
  process.exit(1);
}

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

async function findTmdbId(movie: Movie): Promise<number> {
  const queries = SEARCH_ALIASES[movie.id] ?? [movie.title];

  for (const query of queries) {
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
        if (!seen.has(r.id)) {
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
        return candidate.id;
      }
    }
  }

  throw new Error(`Could not match "${movie.title}" (${movie.year})`);
}

async function fetchWikidataEnwiki(qids: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const batchSize = 45;

  for (let i = 0; i < qids.length; i += batchSize) {
    const batch = qids.slice(i, i + batchSize);
    const url = new URL('https://www.wikidata.org/w/api.php');
    url.searchParams.set('action', 'wbgetentities');
    url.searchParams.set('ids', batch.join('|'));
    url.searchParams.set('props', 'sitelinks/urls');
    url.searchParams.set('sitefilter', 'enwiki');
    url.searchParams.set('format', 'json');

    const res = await fetch(url, {
      headers: {
        'User-Agent': 'WesternsFilmSyllabus/1.0 (static site build script)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`Wikidata lookup failed (${res.status} ${res.statusText})`);
    }
    const json = (await res.json()) as {
      entities: Record<string, { sitelinks?: { enwiki?: { url?: string } } }>;
    };

    for (const [qid, entity] of Object.entries(json.entities ?? {})) {
      const wikiUrl = entity.sitelinks?.enwiki?.url;
      if (wikiUrl) {
        map.set(qid, wikiUrl);
      }
    }
  }

  return map;
}

async function main() {
  const syllabus: Syllabus = JSON.parse(await fs.readFile(SYLLABUS_PATH, 'utf8'));
  const allMovies = syllabus.eras.flatMap((era) => era.movies);

  const movieToQid = new Map<string, string>();
  const missingQid: Movie[] = [];

  for (const movie of allMovies) {
    const tmdbId = await findTmdbId(movie);
    const ext = await tmdbGet<{ wikidata_id?: string | null }>(`/movie/${tmdbId}/external_ids`);
    if (ext.wikidata_id) {
      movieToQid.set(movie.id, ext.wikidata_id);
    } else {
      missingQid.push(movie);
    }
  }

  const wikiMap = await fetchWikidataEnwiki([...movieToQid.values()]);

  let resolved = 0;
  const missingWiki: Movie[] = [...missingQid];

  for (const movie of allMovies) {
    const qid = movieToQid.get(movie.id);
    const wikiUrl = qid ? wikiMap.get(qid) : undefined;
    if (wikiUrl) {
      movie.wikipedia = wikiUrl;
      resolved++;
      console.log(`[${String(resolved).padStart(2, '0')}/${allMovies.length}] ${movie.title} (${movie.year}) -> ${wikiUrl}`);
    } else if (!missingQid.includes(movie)) {
      missingWiki.push(movie);
    }
  }

  await fs.writeFile(SYLLABUS_PATH, JSON.stringify(syllabus, null, 2) + '\n', 'utf8');

  console.log(`\nResolved ${resolved}/${allMovies.length} Wikipedia URLs -> data/syllabus.json`);
  if (missingWiki.length) {
    console.log('Missing Wikipedia URLs:');
    for (const m of missingWiki) {
      console.log(`  - ${m.id}: ${m.title} (${m.year}, Dir. ${m.director})`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

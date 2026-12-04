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
  layout: 'grid-3' | 'grid-4' | 'staggered-232';
  movies: Movie[];
}

interface Syllabus {
  title: string;
  subtitle: string;
  eras: Era[];
}

const ROOT = path.resolve(import.meta.dirname, '..');
const SYLLABUS_PATH = path.join(ROOT, 'data', 'syllabus.json');
const OUT_HTML = path.join(ROOT, 'site', 'index.html');

function escapeHtml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderMarquee(era: Era): string {
  // Repeating Playfair Display banner: 1 clipped outline on the left, 1 solid white active title,
  // and enough outlined repeats to cover ultrawide viewports edge-to-edge.
  const trailingRepeats = Array.from({ length: 10 }, () =>
    `<span class="marquee-outline" aria-hidden="true">${escapeHtml(era.name)}</span>`
  ).join('');

  return `
      <div class="era-marquee">
        <div class="era-marquee-track">
          <span class="marquee-outline marquee-lead" aria-hidden="true">${escapeHtml(era.name)}</span><h2 class="marquee-solid">${escapeHtml(era.name)}</h2>${trailingRepeats}
        </div>
      </div>`;
}

function renderMovieCard(movie: Movie, index: number, isFirstSection: boolean): string {
  const loading = isFirstSection && index < 6 ? 'eager' : 'lazy';
  const titleYear = `${escapeHtml(movie.title)} (${movie.year})`;
  const director = `Dir. ${escapeHtml(movie.director)}`;
  const alt = `${escapeHtml(movie.title)} (${movie.year}) poster`;

  const posterImg = `<img
                src="./posters/${encodeURIComponent(movie.id)}.webp"
                alt="${alt}"
                width="600"
                height="900"
                loading="${loading}"
                decoding="async"
              />`;

  const posterEl = movie.wikipedia
    ? `<a
              class="poster-link"
              href="${escapeHtml(movie.wikipedia)}"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="${titleYear} on Wikipedia"
            >
              <div class="poster-frame">
                ${posterImg}
              </div>
            </a>`
    : `<div class="poster-frame">
              ${posterImg}
            </div>`;

  return `
          <figure class="film-card">
            ${posterEl}
            <figcaption class="film-caption">
              <span class="film-title">${titleYear}</span>
              <span class="film-director">${director}</span>
            </figcaption>
          </figure>`;
}

function renderEraSection(era: Era, eraIndex: number): string {
  const isFirst = eraIndex === 0;
  const gridClass =
    era.layout === 'staggered-232'
      ? 'film-grid film-grid--spaghetti'
      : era.layout === 'grid-4'
        ? 'film-grid film-grid--four'
        : 'film-grid film-grid--three';

  const cards = era.movies.map((m, i) => renderMovieCard(m, i, isFirst)).join('');

  return `
    <section id="${escapeHtml(era.id)}" class="era-section era-section--${escapeHtml(era.id)}" style="--era-bg: ${escapeHtml(era.color)};">
${renderMarquee(era)}
      <div class="era-inner">
        <div class="${gridClass}">${cards}
        </div>
      </div>
    </section>`;
}

async function main() {
  const syllabus: Syllabus = JSON.parse(await fs.readFile(SYLLABUS_PATH, 'utf8'));
  const totalMovies = syllabus.eras.reduce((sum, e) => sum + e.movies.length, 0);

  const sectionsHtml = syllabus.eras.map((era, idx) => renderEraSection(era, idx)).join('\n');

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>The Syllabus of Western Films</title>
    <meta
      name="description"
      content="A curated syllabus of ${totalMovies} essential Westerns across five eras: Classics, Spaghetti, Revisionist, Acid, and Modern — plus a printable checklist PDF."
    />
    <link rel="icon" type="image/svg+xml" href="./favicon.svg" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Mono:ital,wght@0,400;0,500;0,700;1,400&family=Ewert&family=Playfair+Display+SC:wght@400&display=swap"
      rel="stylesheet"
    />
    <link rel="stylesheet" href="./styles.css" />
  </head>
  <body id="top">
    <header class="hero">
      <div class="hero-screen">
        <div class="hero-center">
          <h1 class="hero-title">${escapeHtml(syllabus.title)}</h1>
          <p class="hero-subtitle">a viewing syllabus</p>
        </div>

        <div class="hero-footer">
          <a
            class="pdf-button"
            href="./westerns-syllabus-checklist.pdf"
            download="westerns-syllabus-checklist.pdf"
          >
            Download checklist (PDF)
          </a>
        </div>
      </div>

      <section class="intro-band" aria-label="About The Syllabus of Western Films">
        <div class="intro-inner">
          <div class="intro-body">
            <p>
              Welcome to The Syllabus of Western Films, a comprehensive list of influential and
              notable films in the Western genre, and a resource for anyone interested in Western
              films, from the complete newbie to the total Western&#8209;head.
            </p>
            <p>
              This project began with two friends&rsquo; desire to remedy their own lack of
              knowledge about Westerns. Western film is a vast genre and this list is far from
              complete, so treat it as a jumping off point. And while starting with some of the
              classics will help you to have a deeper appreciation of what came later, by no means
              must you start in the classics. Peruse the list and start with whatever catches your
              eye. You can also click the poster image to open the film&rsquo;s Wikipedia entry.
            </p>
            <div class="intro-notes">
              <p class="intro-notes-label">A few notes:</p>
              <ul>
                <li>
                  Some of these films, especially those in the classics category, are available to
                  watch for free on the
                  <a
                    href="https://archive.org/"
                    target="_blank"
                    rel="noopener noreferrer"
                  >Internet Archive</a>.
                </li>
                <li>Download the checklist PDF if you&rsquo;d like to track your viewing.</li>
                <li>
                  This list was heavily informed by
                  <a
                    href="https://pod.link/1299863834"
                    target="_blank"
                    rel="noopener noreferrer"
                  >Why Theory</a>&rsquo;s episodes covering Westerns and Radical Westerns.
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>
    </header>

    <main>${sectionsHtml}
    </main>

    <footer class="site-footer">
      <div class="site-footer-inner">
        <div class="footer-brand">
          <p class="footer-heading">${escapeHtml(syllabus.title)}</p>
          <p class="footer-credit">
            Poster art via
            <a
              class="tmdb-link"
              href="https://www.themoviedb.org/"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="TMDB"
            >
              <img
                class="tmdb-logo"
                src="./tmdb-logo.svg"
                alt="TMDB"
                width="92"
                height="12"
              />
            </a>
          </p>
        </div>
        <div class="footer-actions">
          <a
            class="pdf-button pdf-button--footer"
            href="./westerns-syllabus-checklist.pdf"
            download="westerns-syllabus-checklist.pdf"
          >
            Download printable checklist (PDF)
          </a>
          <a class="back-to-top" href="#top">&uarr; Top</a>
        </div>
      </div>
    </footer>
  </body>
</html>
`;

  await fs.mkdir(path.dirname(OUT_HTML), { recursive: true });
  await fs.writeFile(OUT_HTML, html, 'utf8');
  console.log(`Generated ${path.relative(ROOT, OUT_HTML)} (${totalMovies} movies across ${syllabus.eras.length} eras)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

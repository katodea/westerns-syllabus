# The Syllabus of Western Films

A viewing syllabus of 71 influential and notable Western films across five eras — Classics, Spaghetti, Revisionist, Acid, and Modern — with a printable viewing checklist PDF.

**Live site:** https://westerns-syllabus.space.fast/

## Structure

- `site/` — Static HTML, CSS, 71 WebP posters, and the printable checklist PDF (published directly to Spacefast)
- `data/syllabus.json` — Single source of truth for the film list, eras, Wikipedia links, and pinned TMDB posters
- `scripts/` — One-time Node/TypeScript scripts to rebuild the HTML, PDF, or poster assets when `data/syllabus.json` changes

## Updating

```bash
npm run build:html       # Regenerate site/index.html from data/syllabus.json
npm run build:pdf        # Regenerate site/westerns-syllabus-checklist.pdf
npm run fetch:posters    # Re-fetch posters from TMDB (requires TMDB_TOKEN in .env)
npm run deploy           # Publish ./site to Spacefast
```

## Credits

Poster artwork via [TMDB](https://www.themoviedb.org/).

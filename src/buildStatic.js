#!/usr/bin/env node
/**
 * Static Site Generator for GitHub Pages (.github.io).
 * Compiles all Markdown files in data/cities/ into dist/ so the entire product
 * runs with zero backend on GitHub Pages CDN.
 */

const fs = require('fs');
const path = require('path');
const store = require('./store');

const ROOT = store.ROOT_DIR;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DIST_DIR = path.join(ROOT, 'dist');

function buildStatic() {
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(DIST_DIR, 'api', 'cities'), { recursive: true });

  // Copy static frontend files
  for (const file of fs.readdirSync(PUBLIC_DIR)) {
    fs.copyFileSync(path.join(PUBLIC_DIR, file), path.join(DIST_DIR, file));
  }

  // Write .nojekyll for GitHub Pages
  fs.writeFileSync(path.join(DIST_DIR, '.nojekyll'), '');

  // Compile cities index
  const cities = store.listCities();
  fs.writeFileSync(
    path.join(DIST_DIR, 'api', 'cities.json'),
    JSON.stringify(
      {
        mode: 'read_only_static',
        built_at: new Date().toISOString(),
        cities,
        roadmap_total_cities: 693,
      },
      null,
      2
    )
  );

  // Compile each city detail JSON
  let totalPois = 0;
  for (const c of cities) {
    const full = store.loadCity(c.id);
    totalPois += full.pois.length;
    fs.writeFileSync(path.join(DIST_DIR, 'api', 'cities', `${c.id}.json`), JSON.stringify(full, null, 2));
  }

  // Compile git history JSON
  fs.writeFileSync(
    path.join(DIST_DIR, 'api', 'git-history.json'),
    JSON.stringify({ commits: store.getGitHistory(30) }, null, 2)
  );

  console.log(`Static build complete: ${cities.length} cities, ${totalPois} POIs -> ${DIST_DIR}`);
}

if (require.main === module) {
  buildStatic();
}

module.exports = { buildStatic };

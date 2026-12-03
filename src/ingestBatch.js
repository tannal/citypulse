#!/usr/bin/env node
/**
 * Daily 100-Markdown Batch Ingestion Pipeline.
 *
 * Drop raw markdown files into:
 *   inbox/<cityId>/<zoneId>.md   OR   inbox/<cityId>__<zoneId>.md
 * Then run:
 *   npm run ingest
 *
 * Parses all files, writes to data/cities/<cityId>/zones/<zoneId>/atlas.md,
 * archives processed files into inbox/_processed/<date>/, and creates one Git commit.
 */

const fs = require('fs');
const path = require('path');
const store = require('./store');
const { parseFrontmatter, serializeFrontmatter } = require('./frontmatter');
const { parseAtlasMarkdown } = require('./atlasParser');

const INBOX_DIR = path.join(store.ROOT_DIR, 'inbox');

function discoverMarkdownFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('_') || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const cityId = entry.name;
      for (const file of fs.readdirSync(full)) {
        if (!file.endsWith('.md')) continue;
        results.push({
          filePath: path.join(full, file),
          cityId,
          zoneId: file.replace(/\.md$/, ''),
        });
      }
    } else if (entry.name.endsWith('.md')) {
      const base = entry.name.replace(/\.md$/, '');
      const parts = base.split('__');
      if (parts.length >= 2) {
        results.push({
          filePath: full,
          cityId: parts[0],
          zoneId: parts.slice(1).join('-'),
        });
      }
    }
  }
  return results;
}

function inferZoneName(zoneId, rawBody) {
  const firstLine = String(rawBody || '').split('\n')[0] || '';
  const m = firstLine.match(/范围是(.{2,18}?)周边/);
  if (m) return `${m[1]}10公里圈`;
  return zoneId;
}

function runBatch() {
  fs.mkdirSync(INBOX_DIR, { recursive: true });
  const files = discoverMarkdownFiles(INBOX_DIR);
  if (!files.length) {
    console.log(`Inbox is empty (${INBOX_DIR}). Drop files as inbox/<cityId>/<zoneId>.md and run again.`);
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  const processedDir = path.join(INBOX_DIR, '_processed', today);
  fs.mkdirSync(processedDir, { recursive: true });

  const writtenRelPaths = [];
  let totalPois = 0;

  for (const item of files) {
    const raw = fs.readFileSync(item.filePath, 'utf8');
    const { data: fm, content } = parseFrontmatter(raw);
    const body = content || raw.trim();
    const parsed = parseAtlasMarkdown(body);

    const cityDir = path.join(store.DATA_DIR, 'cities', item.cityId);
    if (!fs.existsSync(path.join(cityDir, 'city.md'))) {
      fs.mkdirSync(cityDir, { recursive: true });
      const cityStub = serializeFrontmatter(
        {
          id: item.cityId,
          name: fm.city_name || item.cityId,
          province: fm.province || '待补全',
          tier: '全国693城扩展',
          code: '',
          status: 'active',
          tagline: '10公里电动车生活圈图谱',
          archetype: '本地生活圈',
          c2c_focus: '读免费 · 写收费（拒中介）',
        },
        `# ${fm.city_name || item.cityId}\n\n由批量 Markdown 引擎自动建档。`
      );
      const cityMdPath = path.join(cityDir, 'city.md');
      fs.writeFileSync(cityMdPath, cityStub, 'utf8');
      writtenRelPaths.push(path.relative(store.ROOT_DIR, cityMdPath));
    }

    const zoneDir = path.join(cityDir, 'zones', item.zoneId);
    fs.mkdirSync(path.join(zoneDir, 'jobs'), { recursive: true });
    fs.mkdirSync(path.join(zoneDir, 'housing'), { recursive: true });
    fs.mkdirSync(path.join(zoneDir, 'life'), { recursive: true });

    const atlasPath = path.join(zoneDir, 'atlas.md');
    const meta = {
      id: item.zoneId,
      city: item.cityId,
      district: fm.district || '',
      name: fm.name || inferZoneName(item.zoneId, body),
      center: fm.center || '',
      radius_km: Number(fm.radius_km || 10),
      updated_at: today,
      source: 'batch_ingest',
    };

    fs.writeFileSync(atlasPath, serializeFrontmatter(meta, body), 'utf8');
    writtenRelPaths.push(path.relative(store.ROOT_DIR, atlasPath));
    totalPois += parsed.stats.total;

    // Move processed inbox file out of the way
    const dest = path.join(processedDir, `${item.cityId}__${item.zoneId}.md`);
    fs.renameSync(item.filePath, dest);
    console.log(`[OK] ${item.cityId}/${item.zoneId} -> ${parsed.stats.total} POIs`);
  }

  const gitRes = store.gitCommit(
    writtenRelPaths,
    `ingest(batch): import ${files.length} zones (${totalPois} POIs) on ${today}`
  );
  console.log(`Batch complete: ${files.length} zones, ${totalPois} POIs, git=${gitRes.hash || 'no-change'}`);
}

if (require.main === module) {
  runBatch();
}

module.exports = { runBatch, discoverMarkdownFiles };

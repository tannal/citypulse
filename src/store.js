/**
 * Filesystem Storage Engine + Git Version Control Layer.
 * Markdown is the database. Git is the version control. The filesystem is the storage engine.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { parseFrontmatter, serializeFrontmatter } = require('./frontmatter');
const { parseAtlasMarkdown } = require('./atlasParser');

const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const CITIES_DIR = path.join(DATA_DIR, 'cities');

function safeReadFile(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return fs.readFileSync(filePath, 'utf8');
}

function slugify(str) {
  const ascii = String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (ascii && ascii.length >= 2) return ascii.slice(0, 48);
  return `item-${Date.now().toString(36)}`;
}

function gitCommit(relPaths, message) {
  try {
    const paths = Array.isArray(relPaths) ? relPaths : [relPaths];
    execFileSync('git', ['add', ...paths], { cwd: ROOT_DIR, stdio: 'pipe' });
    // Check if there are staged changes
    const status = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT_DIR, encoding: 'utf8' });
    if (!status.trim()) {
      return { committed: false, hash: null, message: 'No changes to commit' };
    }
    execFileSync('git', ['commit', '-m', message], { cwd: ROOT_DIR, stdio: 'pipe' });
    const hash = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT_DIR, encoding: 'utf8' }).trim();
    return { committed: true, hash, message };
  } catch (err) {
    return { committed: false, hash: null, error: err.message };
  }
}

function getGitHistory(limit = 15) {
  try {
    const out = execFileSync(
      'git',
      ['log', `-n`, String(limit), '--pretty=format:%h|%ad|%an|%s', '--date=format:%Y-%m-%d %H:%M'],
      { cwd: ROOT_DIR, encoding: 'utf8', stdio: 'pipe' }
    );
    if (!out.trim()) return [];
    return out
      .trim()
      .split('\n')
      .map((line) => {
        const [hash, date, author, ...msgParts] = line.split('|');
        return { hash, date, author, message: msgParts.join('|') };
      });
  } catch {
    return [];
  }
}

function readCollection(dirPath, extraMeta = {}) {
  if (!fs.existsSync(dirPath)) return [];
  const files = fs
    .readdirSync(dirPath)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .reverse();

  return files.map((file) => {
    const fullPath = path.join(dirPath, file);
    const raw = fs.readFileSync(fullPath, 'utf8');
    const { data, content } = parseFrontmatter(raw);
    return {
      ...extraMeta,
      ...data,
      id: data.id || file.replace(/\.md$/, ''),
      filePath: path.relative(ROOT_DIR, fullPath),
      body: content,
    };
  });
}

function loadZone(cityId, zoneId) {
  const zoneDir = path.join(CITIES_DIR, cityId, 'zones', zoneId);
  const atlasPath = path.join(zoneDir, 'atlas.md');
  const rawAtlas = safeReadFile(atlasPath);
  if (!rawAtlas) return null;

  const { data: meta, content: atlasBody } = parseFrontmatter(rawAtlas);
  const parsed = parseAtlasMarkdown(atlasBody);

  const jobs = readCollection(path.join(zoneDir, 'jobs'), { cityId, zoneId, zoneName: meta.name || zoneId });
  const housing = readCollection(path.join(zoneDir, 'housing'), { cityId, zoneId, zoneName: meta.name || zoneId });
  const life = readCollection(path.join(zoneDir, 'life'), { cityId, zoneId, zoneName: meta.name || zoneId });

  // Cross-link counts onto POIs
  const jobCountByPoi = {};
  const housingCountByPoi = {};
  const lifeCountByPoi = {};
  for (const j of jobs) if (j.poi_ref) jobCountByPoi[j.poi_ref] = (jobCountByPoi[j.poi_ref] || 0) + 1;
  for (const h of housing) if (h.poi_ref) housingCountByPoi[h.poi_ref] = (housingCountByPoi[h.poi_ref] || 0) + 1;
  for (const l of life) if (l.poi_ref) lifeCountByPoi[l.poi_ref] = (lifeCountByPoi[l.poi_ref] || 0) + 1;

  const enrichedPois = parsed.pois.map((poi) => ({
    ...poi,
    cityId,
    zoneId,
    zoneName: meta.name || zoneId,
    linkedJobs: jobCountByPoi[poi.name] || 0,
    linkedHousing: housingCountByPoi[poi.name] || 0,
    linkedLife: lifeCountByPoi[poi.name] || 0,
  }));

  return {
    id: meta.id || zoneId,
    cityId,
    district: meta.district || '',
    name: meta.name || zoneId,
    center: meta.center || '',
    radius_km: meta.radius_km || 10,
    updated_at: meta.updated_at || '',
    source: meta.source || 'platform_seed',
    filePath: path.relative(ROOT_DIR, atlasPath),
    intro: parsed.intro,
    summary: parsed.summary,
    stats: {
      ...parsed.stats,
      jobs: jobs.length,
      housing: housing.length,
      life: life.length,
    },
    pois: enrichedPois,
    jobs,
    housing,
    life,
  };
}

function loadCity(cityId) {
  const cityDir = path.join(CITIES_DIR, cityId);
  const cityMdPath = path.join(cityDir, 'city.md');
  const rawCity = safeReadFile(cityMdPath);
  if (!rawCity) return null;

  const { data: meta, content: overview } = parseFrontmatter(rawCity);
  const zonesDir = path.join(cityDir, 'zones');
  const zoneIds = fs.existsSync(zonesDir)
    ? fs
        .readdirSync(zonesDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
    : [];

  const zones = zoneIds.map((zid) => loadZone(cityId, zid)).filter(Boolean);

  const allPois = zones.flatMap((z) => z.pois);
  const allJobs = zones.flatMap((z) => z.jobs).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const allHousing = zones.flatMap((z) => z.housing).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const allLife = zones.flatMap((z) => z.life).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));

  return {
    id: meta.id || cityId,
    name: meta.name || cityId,
    province: meta.province || '',
    tier: meta.tier || '',
    code: meta.code || '',
    status: meta.status || 'pilot',
    tagline: meta.tagline || '',
    archetype: meta.archetype || '',
    priority_zones: Array.isArray(meta.priority_zones) ? meta.priority_zones : [],
    c2c_focus: meta.c2c_focus || '',
    overview,
    filePath: path.relative(ROOT_DIR, cityMdPath),
    stats: {
      zones: zones.length,
      pois: allPois.length,
      factories: allPois.filter((p) => p.group === 'factory').length,
      food_shops: allPois.filter((p) => p.group === 'food_shop').length,
      amenities: allPois.filter((p) => p.group === 'amenity').length,
      jobs: allJobs.length,
      housing: allHousing.length,
      life: allLife.length,
    },
    zones: zones.map((z) => ({
      id: z.id,
      district: z.district,
      name: z.name,
      center: z.center,
      radius_km: z.radius_km,
      updated_at: z.updated_at,
      source: z.source,
      filePath: z.filePath,
      intro: z.intro,
      summary: z.summary,
      stats: z.stats,
    })),
    pois: allPois,
    jobs: allJobs,
    housing: allHousing,
    life: allLife,
  };
}

function listCities() {
  if (!fs.existsSync(CITIES_DIR)) return [];
  const dirs = fs
    .readdirSync(CITIES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  const order = ['dongguan', 'kunming', 'shenzhen', 'tianjin'];
  dirs.sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });

  return dirs
    .map((id) => {
      const c = loadCity(id);
      if (!c) return null;
      return {
        id: c.id,
        name: c.name,
        province: c.province,
        tier: c.tier,
        code: c.code,
        status: c.status,
        tagline: c.tagline,
        archetype: c.archetype,
        c2c_focus: c.c2c_focus,
        priority_zones: c.priority_zones,
        stats: c.stats,
      };
    })
    .filter(Boolean);
}

function createPost({ cityId, zoneId, kind, payload }) {
  if (!['jobs', 'housing', 'life'].includes(kind)) {
    throw new Error(`Invalid post kind: ${kind}`);
  }
  const cityDir = path.join(CITIES_DIR, cityId);
  if (!fs.existsSync(cityDir)) {
    throw new Error(`Unknown city: ${cityId}`);
  }

  // Fallback to first zone if zoneId not provided
  let targetZone = zoneId;
  if (!targetZone) {
    const zonesDir = path.join(cityDir, 'zones');
    const existing = fs.existsSync(zonesDir) ? fs.readdirSync(zonesDir) : [];
    targetZone = existing[0] || 'general';
  }

  const targetDir = path.join(cityDir, 'zones', targetZone, kind);
  fs.mkdirSync(targetDir, { recursive: true });

  const ts = new Date().toISOString();
  const shortId = `${kind.slice(0, 4)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const fileName = `${shortId}.md`;
  const fullPath = path.join(targetDir, fileName);

  const tags = Array.isArray(payload.tags)
    ? payload.tags
    : String(payload.tags || '')
        .split(/[,，、\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);

  const frontmatter = {
    id: shortId,
    title: String(payload.title || '未命名发布').trim(),
    poi_ref: String(payload.poi_ref || '').trim(),
    author: String(payload.author || '匿名本地用户').trim(),
    tags,
    created_at: ts,
  };

  if (kind === 'jobs') {
    frontmatter.type = payload.type || 'referral';
    frontmatter.company = String(payload.company || payload.poi_ref || '本地用工方').trim();
    frontmatter.salary = String(payload.salary || '面议').trim();
    frontmatter.bounty = String(payload.bounty || '无中介费').trim();
    frontmatter.verified = false;
    frontmatter.contact_masked = '解锁后查看联系方式';
    frontmatter.contact_raw = String(payload.contact || '站内联系').trim();
  } else if (kind === 'housing') {
    frontmatter.type = payload.type || 'rent';
    frontmatter.location = String(payload.location || payload.poi_ref || '').trim();
    frontmatter.price = String(payload.price || '面议').trim();
    frontmatter.deposit = String(payload.deposit || '押一付一').trim();
    frontmatter.verified = false;
    frontmatter.contact_masked = '解锁后查看房东/室友联系方式';
    frontmatter.contact_raw = String(payload.contact || '站内联系').trim();
  } else if (kind === 'life') {
    frontmatter.category = String(payload.category || '真实分享').trim();
    frontmatter.rating = payload.rating ? Number(payload.rating) : 4.5;
  }

  const md = serializeFrontmatter(frontmatter, payload.body || '');
  fs.writeFileSync(fullPath, md, 'utf8');

  const relPath = path.relative(ROOT_DIR, fullPath);
  const gitRes = gitCommit(relPath, `feat(${cityId}/${targetZone}): add ${kind} "${frontmatter.title}"`);

  return {
    id: shortId,
    filePath: relPath,
    git: gitRes,
    record: { ...frontmatter, cityId, zoneId: targetZone, body: payload.body || '', filePath: relPath },
  };
}

function ingestZoneMarkdown({ cityId, zoneId, district, zoneName, center, radius_km, rawMarkdown }) {
  const cityDir = path.join(CITIES_DIR, cityId);
  if (!fs.existsSync(cityDir)) {
    throw new Error(`Unknown city: ${cityId}`);
  }
  const cleanZoneId = zoneId ? slugify(zoneId) : slugify(zoneName || `zone-${Date.now().toString(36)}`);
  const zoneDir = path.join(cityDir, 'zones', cleanZoneId);
  fs.mkdirSync(path.join(zoneDir, 'jobs'), { recursive: true });
  fs.mkdirSync(path.join(zoneDir, 'housing'), { recursive: true });
  fs.mkdirSync(path.join(zoneDir, 'life'), { recursive: true });

  const atlasPath = path.join(zoneDir, 'atlas.md');
  const today = new Date().toISOString().slice(0, 10);

  // Strip frontmatter if user pasted one, then wrap cleanly
  const { content: bodyOnly } = parseFrontmatter(rawMarkdown);
  const finalBody = bodyOnly || String(rawMarkdown || '').trim();
  const parsed = parseAtlasMarkdown(finalBody);

  const meta = {
    id: cleanZoneId,
    city: cityId,
    district: String(district || '').trim(),
    name: String(zoneName || cleanZoneId).trim(),
    center: String(center || '').trim(),
    radius_km: Number(radius_km || 10),
    updated_at: today,
    source: 'markdown_ingest',
  };

  const md = serializeFrontmatter(meta, finalBody);
  fs.writeFileSync(atlasPath, md, 'utf8');

  const relPath = path.relative(ROOT_DIR, atlasPath);
  const gitRes = gitCommit(
    relPath,
    `ingest(${cityId}/${cleanZoneId}): import ${parsed.stats.total} POIs from raw markdown`
  );

  return {
    cityId,
    zoneId: cleanZoneId,
    filePath: relPath,
    stats: parsed.stats,
    git: gitRes,
  };
}

module.exports = {
  ROOT_DIR,
  DATA_DIR,
  listCities,
  loadCity,
  loadZone,
  createPost,
  ingestZoneMarkdown,
  getGitHistory,
  gitCommit,
};

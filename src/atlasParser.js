/**
 * Unstructured Chinese Local-Atlas Markdown Parser.
 * Turns daily raw 3km zone markdown drops (tables, ｜-separated lines,
 * 、-separated transit/parking lists, and summary paragraphs) into structured POIs.
 */

const MAJOR_SECTION_RE = /^([一二三四五六七八九十]+)[、.．]\s*(.+)$/;
const SUBSECTION_KEYWORDS = [
  '振华路',
  '稍远一点',
  '写字楼',
  '电商园',
  '公园周边',
  '1.5公里外',
  '1公里外',
  '便利店',
  '学校',
  '医疗',
  '公园与广场',
  '公交站',
  '加油站',
  '停车场',
  '餐饮',
  '商超',
  '菜市场',
  '医院',
  '地铁站',
];

function classifySection(title, subTitle) {
  const combined = `${title} ${subTitle}`;
  if (/写字楼|电商园|产业园/.test(subTitle)) return { group: 'factory', subCategory: '写字楼/园区' };
  if (/工厂|企业/.test(title)) return { group: 'factory', subCategory: '工厂/企业' };
  if (/便利店/.test(subTitle)) return { group: 'food_shop', subCategory: '便利店' };
  if (/店铺|餐饮|1\.5公里|500米/.test(combined)) return { group: 'food_shop', subCategory: '餐饮/店铺' };
  if (/学校/.test(subTitle)) return { group: 'amenity', subCategory: '学校' };
  if (/医疗|医院/.test(subTitle)) return { group: 'amenity', subCategory: '医疗' };
  if (/公园|广场/.test(subTitle)) return { group: 'amenity', subCategory: '公园/广场' };
  if (/公交|地铁/.test(subTitle)) return { group: 'amenity', subCategory: '公交/交通' };
  if (/加油站/.test(subTitle)) return { group: 'amenity', subCategory: '加油站' };
  if (/停车场/.test(subTitle)) return { group: 'amenity', subCategory: '停车场' };
  return { group: 'amenity', subCategory: subTitle || title || '其他配套' };
}

function extractSignals(text) {
  const s = String(text || '');
  let distance_text = null;
  let distance_m = null;

  const kmMatch = s.match(/(?:距[^0-9]*?)?(\d+(?:\.\d+)?)\s*公里/);
  const mMatch = s.match(/(?:距[^0-9]*?)?(\d+)\s*米/);
  if (kmMatch) {
    distance_text = `${kmMatch[1]}公里`;
    distance_m = Math.round(parseFloat(kmMatch[1]) * 1000);
  } else if (mMatch) {
    // Avoid matching "西80米" / "北340米" / "东40米" if there is a standalone distance later
    const allM = [...s.matchAll(/([东南西北])?(\d+)\s*米/g)];
    const preferred = allM.find((m) => !m[1]) || allM[allM.length - 1];
    if (preferred) {
      distance_text = `${preferred[2]}米`;
      distance_m = parseInt(preferred[2], 10);
    }
  }

  const phoneMatch = s.match(/(0\d{2,3}-\d{7,11}|1[3-9]\d{9})/);
  const phone = phoneMatch ? phoneMatch[1] : null;

  const ratingMatch = s.match(/评分\s*(\d+(?:\.\d+)?)/);
  const rating = ratingMatch ? parseFloat(ratingMatch[1]) : null;

  const priceMatch = s.match(/人均\s*(\d+(?:\.\d+)?)\s*元/);
  const price_per_person = priceMatch ? `人均${priceMatch[1]}元` : null;

  const hoursMatch = s.match(/(24小时(?:开放)?|全天开放|\d{2}:\d{2}-(?:次日)?\d{2}:\d{2})/);
  const hours = hoursMatch ? hoursMatch[1] : null;

  const visitsMatch = s.match(/近30天([\d.]+万?)人到访/);
  const visits_30d = visitsMatch ? `近30天${visitsMatch[1]}人到访` : null;

  const highlights = [];
  if (/五险一金/.test(s)) highlights.push('五险一金');
  if (/两周一倒/.test(s)) highlights.push('两周一倒');
  if (/24小时/.test(s)) highlights.push('24小时');
  if (/二甲/.test(s)) highlights.push('二甲医院');
  if (/免费/.test(s)) highlights.push('有免费设施');
  if (/优惠价/.test(s)) {
    const disc = s.match(/92#[^，,。；;]+/);
    highlights.push(disc ? disc[0] : '有优惠');
  }
  if (/团购/.test(s)) {
    const grp = s.match(/团购[^，,。；;]+/);
    if (grp) highlights.push(grp[0]);
  }
  if (/招牌/.test(s)) {
    const sig = s.match(/招牌[^，,。；;]+/);
    if (sig) highlights.push(sig[0]);
  }

  let commute_ring = null;
  let ebike_mins = null;
  if (distance_m !== null) {
    // 城市电动车实际综合均速约 20km/h (≈ 333m/min)，最低按 1 分钟计
    ebike_mins = Math.max(1, Math.round(distance_m / 333));
    if (distance_m <= 1500) commute_ring = 'walk';
    else if (distance_m <= 5000) commute_ring = 'ebike_near';
    else commute_ring = 'ebike_10km';
  }

  return {
    distance_text,
    distance_m,
    commute_ring,
    ebike_mins,
    phone,
    rating,
    price_per_person,
    hours,
    visits_30d,
    highlights,
  };
}

function isSubsectionHeading(line) {
  if (line.includes('|') || line.includes('｜')) return false;
  if (line.length > 36) return false;
  if (/^[一二三四五六七八九十]+[、.]/.test(line)) return false;
  if (line.includes('、') && line.split('、').length >= 3) return false;
  return SUBSECTION_KEYWORDS.some((kw) => line.startsWith(kw) || line.includes(kw));
}

function parseAtlasMarkdown(rawContent) {
  const lines = String(rawContent || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let intro = '';
  let summary = '';
  let currentMajor = '';
  let currentSub = '';
  const pois = [];
  const sectionsMeta = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Skip trailing helper question if present
    if (/^需要我帮你算/.test(line)) continue;

    // Area summary paragraph
    if (/^这一圈的特点/.test(line) || /^片区特点/.test(line)) {
      summary = line;
      continue;
    }

    // Major section header (一、工厂与企业...)
    const majorMatch = line.match(MAJOR_SECTION_RE);
    if (majorMatch) {
      currentMajor = majorMatch[2].trim();
      currentSub = '';
      sectionsMeta.push(currentMajor);
      continue;
    }

    // Intro line before first major section
    if (!currentMajor) {
      intro = intro ? `${intro}\n${line}` : line;
      continue;
    }

    // Table header skip
    if (/^地点\s*\|/.test(line) || /^---/.test(line)) {
      continue;
    }

    // Subsection heading
    if (isSubsectionHeading(line)) {
      currentSub = line;
      continue;
    }

    const { group, subCategory } = classifySection(currentMajor, currentSub);

    // Case 1: Half-width pipe table row: 地点|距公园|说明
    if (line.includes('|')) {
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length >= 2) {
        const name = parts[0];
        const distCol = parts.length >= 3 ? parts[1] : '';
        const descCol = parts.length >= 3 ? parts.slice(2).join(' · ') : parts[1];
        const combinedText = `${distCol} ${descCol}`;
        const signals = extractSignals(combinedText);
        pois.push({
          id: `poi-${pois.length + 1}`,
          name,
          group,
          majorSection: currentMajor,
          subSection: currentSub || subCategory,
          subCategory,
          description: descCol,
          raw: line,
          ...signals,
        });
        continue;
      }
    }

    // Case 2: Full-width pipe item: 名称｜说明
    if (line.includes('｜')) {
      const idx = line.indexOf('｜');
      const name = line.slice(0, idx).trim();
      const desc = line.slice(idx + 1).trim();
      const signals = extractSignals(desc);
      // Re-classify individual items if a convenience store is listed under 500m shops
      let finalSub = subCategory;
      if (group === 'food_shop' && /便利店|美宜佳|天猫小店/.test(name)) {
        finalSub = '便利店';
      } else if (group === 'food_shop' && /有限|科技|自动化|CJTconn|线束/.test(name)) {
        finalSub = '周边企业/商铺';
      }
      pois.push({
        id: `poi-${pois.length + 1}`,
        name,
        group,
        majorSection: currentMajor,
        subSection: currentSub || finalSub,
        subCategory: finalSub,
        description: desc,
        raw: line,
        ...signals,
      });
      continue;
    }

    // Case 3: 顿号-separated list (公交站 / 停车场)
    if (line.includes('、') && line.split('、').length >= 2) {
      const cleaned = line.replace(/[。.]$/, '');
      const items = cleaned.split('、').map((x) => x.trim()).filter(Boolean);
      for (const item of items) {
        const parenMatch = item.match(/^(.+?)[（(](.+)[）)]$/);
        const name = parenMatch ? parenMatch[1].trim() : item;
        const desc = parenMatch ? parenMatch[2].trim() : currentSub || '';
        const signals = extractSignals(desc);
        pois.push({
          id: `poi-${pois.length + 1}`,
          name,
          group,
          majorSection: currentMajor,
          subSection: currentSub || subCategory,
          subCategory,
          description: desc,
          raw: item,
          ...signals,
        });
      }
      continue;
    }
  }

  const stats = {
    total: pois.length,
    factory: pois.filter((p) => p.group === 'factory').length,
    food_shop: pois.filter((p) => p.group === 'food_shop').length,
    amenity: pois.filter((p) => p.group === 'amenity').length,
  };

  return {
    intro,
    summary,
    sections: sectionsMeta,
    stats,
    pois,
  };
}

module.exports = { parseAtlasMarkdown };

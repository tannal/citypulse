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
  '1.5公里步行圈',
  '1.5-5公里电驴圈',
  '3公里内近圈',
  '3-10公里电驴圈',
  '5-10公里值得专门去的',
  '24小时/高热度便利店',
  '便利店',
  '学校',
  '医疗',
  '医院/卫生站',
  '医院/社康',
  '公园与广场',
  '公交站',
  '地铁站与核心公交',
  '加油站',
  '充电站',
  '停车场',
  '餐饮',
  '商超',
  '菜市场',
  '医院',
  '地铁站',
  '万溪冲',
  '大学城·雨花',
  '昆明南站',
  '石龙路',
  '斗南',
  '工厂与园区',
  '春融街',
];

function classifySection(title, subTitle) {
  const combined = `${title} ${subTitle}`;
  if (/租房集中区|住宿最集中|高铁站片/.test(combined)) return { group: 'housing', subCategory: /高铁站片/.test(subTitle) ? '酒店/短租' : '租房集中区' };
  if (/写字楼|电商园|产业园|数字经济|云上小镇|春融街/.test(subTitle)) return { group: 'factory', subCategory: '写字楼/园区' };
  if (/工厂|企业|园区/.test(title) || /工厂与园区/.test(subTitle)) return { group: 'factory', subCategory: '工厂/企业' };
  if (/便利店/.test(subTitle)) return { group: 'food_shop', subCategory: '便利店' };
  if (/店铺|餐饮|商圈|1\.5公里|500米|电驴圈|值得专门去|斗南/.test(combined)) return { group: 'food_shop', subCategory: '餐饮/商圈' };
  if (/学校/.test(subTitle)) return { group: 'amenity', subCategory: '学校' };
  if (/医疗|医院|卫生站/.test(subTitle)) return { group: 'amenity', subCategory: '医疗' };
  if (/公园|广场/.test(subTitle)) return { group: 'amenity', subCategory: '公园/广场' };
  if (/公交|地铁/.test(subTitle)) return { group: 'amenity', subCategory: '地铁/公交' };
  if (/加油站|充电站/.test(subTitle)) return { group: 'amenity', subCategory: '加油/充电' };
  if (/停车场/.test(subTitle)) return { group: 'amenity', subCategory: '停车场' };
  return { group: 'amenity', subCategory: subTitle || title || '其他配套' };
}

function extractSignals(text) {
  const s = String(text || '');
  let distance_text = null;
  let distance_m = null;

  const kmMatch = s.match(/(?:距[^0-9]*?)?(\d+(?:\.\d+)?)\s*(?:公里|km|KM)/);
  const mMatch = s.match(/(?:距[^0-9]*?)?(\d+)\s*米/);
  if (kmMatch) {
    distance_text = `${kmMatch[1]}公里`;
    distance_m = Math.round(parseFloat(kmMatch[1]) * 1000);
  } else if (mMatch) {
    const allM = [...s.matchAll(/([东南西北])?(\d+)\s*米/g)];
    const preferred = allM.find((m) => !m[1]) || allM[allM.length - 1];
    if (preferred) {
      distance_text = `${preferred[2]}米`;
      distance_m = parseInt(preferred[2], 10);
    }
  }

  const phoneMatch = s.match(/(0\d{2,3}-\d{7,11}|1[3-9]\d{9}|400\d{7})/);
  const phone = phoneMatch ? phoneMatch[1] : null;

  const ratingMatch = s.match(/评分\s*(\d+(?:\.\d+)?)/);
  const rating = ratingMatch ? parseFloat(ratingMatch[1]) : null;

  const priceMatch = s.match(/人均\s*(\d+(?:\.\d+)?)\s*元|(\d+)元起/);
  const price_per_person = priceMatch
    ? priceMatch[1]
      ? `人均${priceMatch[1]}元`
      : `${priceMatch[2]}元起`
    : null;

  const hoursMatch = s.match(/(24小时(?:开放)?|全天(?:开放)?|\d{2}:\d{2}\s*[-–]\s*(?:次日)?\d{2}:\d{2})/);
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

    // Skip metadata / notes lines
    if (/^(?:需要我帮你算|城市：|说明：|租房价格说明：)/.test(line)) continue;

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

    // Table header skip
    if (/^(?:地点|店名|名称|片区[^|]*)\s*\|/.test(line) || /^---/.test(line)) {
      continue;
    }

    // Subsection heading (works even before 一、 for thematic pre-sections)
    if (isSubsectionHeading(line)) {
      currentSub = line;
      continue;
    }

    // Intro line before any major or sub section
    if (!currentMajor && !currentSub) {
      intro = intro ? `${intro}\n${line}` : line;
      continue;
    }

    const { group, subCategory } = classifySection(currentMajor, currentSub);

    // Case 0: Full-width colon item (with optional pipe segments): 名称：地址，距离|评分|人均|特色
    if (line.includes('：') && !line.includes('｜')) {
      const colonIdx = line.indexOf('：');
      const name = line.slice(0, colonIdx).trim();
      const rest = line.slice(colonIdx + 1).trim();
      if (name && name.length <= 42 && !/^(?:城市|说明|租房价格说明|这一圈的特点|片区特点|核心小车主干道)/.test(name)) {
        const desc = rest.replace(/\s*\|\s*/g, ' · ');
        const signals = extractSignals(rest);
        let finalGroup = group;
        let finalSub = subCategory;
        if (/便利店|7-ELEVEn|门市部/.test(name)) { finalGroup = 'food_shop'; finalSub = '便利店'; }
        else if (/公园|广场|游园|梨园/.test(name) && group !== 'factory') { finalGroup = 'amenity'; finalSub = '公园/广场'; }
        else if (/医院|卫生服务/.test(name)) { finalGroup = 'amenity'; finalSub = '医疗'; }
        else if (/充电站|加油站/.test(name)) { finalGroup = 'amenity'; finalSub = '加油/充电'; }
        else if (/地铁站|公交站/.test(name)) { finalGroup = 'amenity'; finalSub = '地铁/公交'; }
        else if (/幼儿园|培训学校|学校/.test(name)) { finalGroup = 'amenity'; finalSub = '学校'; }
        pois.push({
          id: `poi-${pois.length + 1}`,
          name,
          group: finalGroup,
          majorSection: currentMajor || currentSub,
          subSection: currentSub || finalSub,
          subCategory: finalSub,
          description: desc,
          raw: line,
          ...signals,
        });
        continue;
      }
    }

    // Case 1: Half-width pipe table row (3, 4, 5, or 6 columns)
    if (line.includes('|')) {
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length >= 2) {
        const name = parts[0];
        let descCol = '';
        let combinedText = '';
        let extraRating = null;
        let extraPrice = null;
        let extraHours = null;

        if (parts.length === 6) {
          // 店名|地址，距离|评分|人均|营业时间|特色
          const [, addrDist, rat, per, hrs, feat] = parts;
          if (/^\d+(\.\d+)?$/.test(rat)) extraRating = parseFloat(rat);
          if (per && per !== '—' && per !== '-') extraPrice = per.includes('人均') ? per : `人均${per}`;
          if (hrs && hrs !== '—' && hrs !== '-') extraHours = hrs;
          descCol = [addrDist, feat].filter((x) => x && x !== '—' && x !== '-').join(' · ');
          combinedText = `${addrDist} ${hrs} ${feat}`;
        } else if (parts.length === 5) {
          // 店名|地址，距离|评分|营业时间|说明
          const [, addrDist, rat, hrs, note] = parts;
          if (/^\d+(\.\d+)?$/.test(rat)) extraRating = parseFloat(rat);
          if (hrs && hrs !== '—' && hrs !== '-') extraHours = hrs;
          descCol = [addrDist, note].filter((x) => x && x !== '—' && x !== '-').join(' · ');
          combinedText = `${addrDist} ${hrs} ${note}`;
        } else if (parts.length === 4) {
          // 片区/小区名|距中心|常见户型与参考月租区间|通勤特点
          const [, distCol, rentCol, commuteCol] = parts;
          descCol = [rentCol, commuteCol].filter((x) => x && x !== '—' && x !== '-').join(' · ');
          combinedText = `${distCol} ${rentCol} ${commuteCol}`;
        } else {
          const distCol = parts.length >= 3 ? parts[1] : '';
          descCol = parts.length >= 3 ? parts.slice(2).join(' · ') : parts[1];
          combinedText = `${distCol} ${descCol}`;
        }

        const signals = extractSignals(combinedText);
        if (extraRating && !signals.rating) signals.rating = extraRating;
        if (extraPrice && !signals.price_per_person) signals.price_per_person = extraPrice;
        if (extraHours && !signals.hours) signals.hours = extraHours;

        let finalGroup = group;
        let finalSub = subCategory;
        if (/公园|湿地/.test(name)) { finalGroup = 'amenity'; finalSub = '公园/广场'; }
        else if (/医院|卫生服务/.test(name)) { finalGroup = 'amenity'; finalSub = '医疗'; }
        else if (/充电站|加油站/.test(name)) { finalGroup = 'amenity'; finalSub = '加油/充电'; }
        else if (/大学|学院/.test(name) && !/酒店|便利店|商业/.test(name)) { finalGroup = 'amenity'; finalSub = '学校'; }

        pois.push({
          id: `poi-${pois.length + 1}`,
          name,
          group: finalGroup,
          majorSection: currentMajor || currentSub,
          subSection: currentSub || finalSub,
          subCategory: finalSub,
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

  // Deduplicate POIs by name, keeping the richer entry (prefers one with distance_m)
  const dedupMap = new Map();
  for (const poi of pois) {
    const key = poi.name.trim();
    const prev = dedupMap.get(key);
    if (!prev) {
      dedupMap.set(key, poi);
    } else {
      const prevScore = (prev.distance_m !== null ? 10 : 0) + (prev.description || '').length + (prev.rating ? 5 : 0);
      const nextScore = (poi.distance_m !== null ? 10 : 0) + (poi.description || '').length + (poi.rating ? 5 : 0);
      if (nextScore > prevScore) dedupMap.set(key, poi);
    }
  }
  const uniquePois = [...dedupMap.values()];

  const stats = {
    total: uniquePois.length,
    factory: uniquePois.filter((p) => p.group === 'factory').length,
    food_shop: uniquePois.filter((p) => p.group === 'food_shop').length,
    housing_poi: uniquePois.filter((p) => p.group === 'housing').length,
    amenity: uniquePois.filter((p) => p.group === 'amenity').length,
  };

  return {
    intro,
    summary,
    sections: sectionsMeta,
    stats,
    pois: uniquePois,
  };
}

module.exports = { parseAtlasMarkdown };

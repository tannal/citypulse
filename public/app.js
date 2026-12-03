const state = {
  cities: [],
  currentCity: null,
  selectedZoneId: 'all',
  activeTab: 'atlas', // atlas | jobs | housing | life
  poiCategory: 'all',
  commuteFilter: 'all', // all | walk | ebike_near | ebike_10km
  search: '',
  unlockedIds: new Set(),
};

const appEl = document.getElementById('app');

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (el.hidden = true), 3200);
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

async function loadCities() {
  const res = await api('./api/cities.json');
  state.cities = res.cities;
  render();
}

async function openCity(cityId) {
  const city = await api(`./api/cities/${cityId}.json`);
  state.currentCity = city;
  state.selectedZoneId = 'all';
  state.activeTab = city.jobs.length > 0 ? 'jobs' : 'atlas';
  state.poiCategory = 'all';
  state.commuteFilter = 'all';
  state.search = '';
  document.getElementById('btnSwitchCity').style.display = 'inline-block';
  render();
}

function goHome() {
  state.currentCity = null;
  document.getElementById('btnSwitchCity').style.display = 'none';
  loadCities();
}

function renderCityPicker() {
  const cards = state.cities
    .map(
      (c) => `
    <div class="city-card" data-city="${esc(c.id)}">
      <div class="city-card-head">
        <span class="city-name">${esc(c.name)}</span>
        <span class="city-status ${c.status === 'active' ? 'active' : 'pilot'}">
          ${c.status === 'active' ? '已上线样板' : '持续更新中'}
        </span>
      </div>
      <div class="city-tagline">${esc(c.tagline)}</div>
      <div class="tags">
        <span class="tag green">${esc(c.archetype)}</span>
        ${c.code ? `<span class="tag">区号 ${esc(c.code)}</span>` : ''}
      </div>
      <div class="city-stats">
        <div class="city-stat"><strong>${c.stats.pois}</strong><span>点位</span></div>
        <div class="city-stat"><strong>${c.stats.jobs}</strong><span>招聘</span></div>
        <div class="city-stat"><strong>${c.stats.housing}</strong><span>住宿</span></div>
        <div class="city-stat"><strong>${c.stats.life}</strong><span>分享</span></div>
      </div>
    </div>`
    )
    .join('');

  appEl.innerHTML = `
    <section class="hero">
      <h1>选城市 · 看 10 公里电动车生活圈：招聘 · 住宿 · 吃喝玩乐</h1>
      <p>第一版纯净只读：所有工厂、商铺、医疗、公交与本地真实信息免登录、完全免费查阅。我们坚持「读免费、写收费、拒中介」，把黑中介广告挡在门外。</p>
      <div class="hero-badges">
        <span class="hero-badge">10公里电动车无车生活圈</span>
        <span class="hero-badge">首批 4 城：东莞 · 昆明 · 深圳 · 天津</span>
        <span class="hero-badge">读完全免费 · 零中介广告</span>
      </div>
    </section>
    <div class="city-grid">${cards}</div>
    <div class="roadmap-box">
      <strong>全国 693 城日更引擎：</strong> 平台每日持续更新 10 公里生活圈 Markdown 图谱，所有更新均由 Git 版本记录可追溯。当前为 <strong>V1 纯净只读版</strong>，先用真实高密度信息服务本地用户。
    </div>
  `;

  appEl.querySelectorAll('.city-card').forEach((el) => {
    el.addEventListener('click', () => openCity(el.dataset.city));
  });
}

function filterByZoneAndSearch(items, fields) {
  const q = state.search.trim().toLowerCase();
  return items.filter((item) => {
    if (state.selectedZoneId !== 'all' && item.zoneId !== state.selectedZoneId) return false;
    if (!q) return true;
    return fields.some((f) => String(item[f] || '').toLowerCase().includes(q));
  });
}

function renderJobs(city) {
  const jobs = filterByZoneAndSearch(city.jobs, ['title', 'company', 'poi_ref', 'body', 'salary', 'bounty']);
  if (!jobs.length) {
    return `<div class="card"><p>该片区精选直招/内推正在人工核验中，可先切到「全部地址图谱」查看本区所有工厂与电话。</p></div>`;
  }
  return `<div class="card-list">${jobs
    .map((j) => {
      const unlocked = state.unlockedIds.has(j.id);
      return `
      <article class="card">
        <div class="card-top">
          <h3 class="card-title">${esc(j.title)}</h3>
          <span class="price-tag">${esc(j.salary || '面议')}</span>
        </div>
        ${j.bounty ? `<div class="bounty-bar">已核验亮点：${esc(j.bounty)}</div>` : ''}
        <div class="tags">
          <span class="tag green">${j.type === 'referral' ? '老乡内推' : '直招'}</span>
          ${j.verified ? `<span class="tag blue">人工核验</span>` : ''}
          ${(j.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
        </div>
        <div class="card-body">${esc(j.body)}</div>
        <div class="card-foot">
          <span>${esc(j.author)} · ${esc(j.zoneName)}</span>
          ${
            unlocked
              ? `<strong style="color:var(--primary)">${esc(j.contact_raw)}</strong>`
              : `<button class="btn btn-outline btn-sm" data-unlock="${esc(j.id)}">免费查看联系方式</button>`
          }
        </div>
      </article>`;
    })
    .join('')}</div>`;
}

function renderHousing(city) {
  const list = filterByZoneAndSearch(city.housing, ['title', 'location', 'poi_ref', 'body', 'price']);
  const housingPois = filterByZoneAndSearch(
    city.pois.filter((p) => p.group === 'housing'),
    ['name', 'description', 'subCategory']
  );

  const postsHtml = list.length
    ? `<h3 style="margin:0 0 10px;">精选房东直租 / 合租（${list.length} 条）</h3>
       <div class="card-list" style="margin-bottom:22px;">${list
         .map((h) => {
           const unlocked = state.unlockedIds.has(h.id);
           return `
      <article class="card">
        <div class="card-top">
          <h3 class="card-title">${esc(h.title)}</h3>
          <span class="price-tag">${esc(h.price || '面议')}</span>
        </div>
        <div class="tags">
          <span class="tag green">${h.type === 'roommate' ? '找合租' : '房东直租'}</span>
          ${h.deposit ? `<span class="tag amber">${esc(h.deposit)}</span>` : ''}
          ${(h.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
        </div>
        <div class="card-body">${esc(h.body)}</div>
        <div class="card-foot">
          <span>${esc(h.location || h.zoneName)} · ${esc(h.author)}</span>
          ${
            unlocked
              ? `<strong style="color:var(--primary)">${esc(h.contact_raw)}</strong>`
              : `<button class="btn btn-outline btn-sm" data-unlock="${esc(h.id)}">免费查看房东联系</button>`
          }
        </div>
      </article>`;
         })
         .join('')}</div>`
    : '';

  const poiHtml = housingPois.length
    ? `<h3 style="margin:0 0 10px;">租房集中区 & 短租酒店图谱（${housingPois.length} 个片区/点位）</h3>
       <div class="poi-grid">${housingPois.map((p) => renderPoiCard(p)).join('')}</div>`
    : '';

  if (!postsHtml && !poiHtml) {
    return `<div class="card"><p>该片区直租房源与租房集中区正在整理中。</p></div>`;
  }
  return postsHtml + poiHtml;
}

function renderPoiCard(p) {
  return `
    <div class="poi-card">
      <div class="card-top">
        <span class="poi-name">${esc(p.name)}</span>
        <div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;">
          ${p.distance_text ? `<span class="tag blue">${esc(p.distance_text)}</span>` : ''}
          ${p.ebike_mins ? `<span class="tag green">电驴约${p.ebike_mins}分</span>` : ''}
        </div>
      </div>
      <div class="tags">
        <span class="tag">${esc(p.subCategory)}</span>
        ${p.rating ? `<span class="tag amber">★ ${esc(p.rating)}</span>` : ''}
        ${p.price_per_person ? `<span class="tag">${esc(p.price_per_person)}</span>` : ''}
        ${p.hours ? `<span class="tag green">${esc(p.hours)}</span>` : ''}
        ${p.visits_30d ? `<span class="tag">${esc(p.visits_30d)}</span>` : ''}
        ${(p.highlights || []).map((h) => `<span class="tag amber">${esc(h)}</span>`).join('')}
      </div>
      ${p.description ? `<div class="poi-desc">${esc(p.description)}</div>` : ''}
      <div class="card-foot">
        <span>${p.phone ? `☎ ${esc(p.phone)}` : esc(p.zoneName)}</span>
        ${p.linkedJobs ? `<span class="tag green">关联 ${p.linkedJobs} 条核验招工</span>` : ''}
      </div>
    </div>
  `;
}

function renderLife(city) {
  const shares = filterByZoneAndSearch(city.life, ['title', 'poi_ref', 'body', 'category']);
  const foodPois = filterByZoneAndSearch(
    city.pois.filter((p) => p.group === 'food_shop' || p.subCategory === '公园/广场'),
    ['name', 'description', 'subCategory']
  );

  const shareHtml = shares.length
    ? `<h3 style="margin:0 0 10px;">本地真实分享与避坑指南</h3>
       <div class="card-list" style="margin-bottom:22px;">
         ${shares
           .map(
             (s) => `
         <article class="card">
           <div class="card-top">
             <h3 class="card-title">${esc(s.title)}</h3>
             ${s.rating ? `<span class="tag amber">评分 ${esc(s.rating)}</span>` : ''}
           </div>
           <div class="tags">
             <span class="tag green">${esc(s.category || '真实分享')}</span>
             ${(s.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
           </div>
           <div class="card-body">${esc(s.body)}</div>
           <div class="card-foot">
             <span>${esc(s.author)} · ${esc(s.zoneName)}</span>
             ${s.poi_ref ? `<span>关联点位：${esc(s.poi_ref)}</span>` : ''}
           </div>
         </article>`
           )
           .join('')}
       </div>`
    : '';

  return (
    shareHtml +
    `<h3 style="margin:0 0 10px;">周边餐饮、便利店与公园（${foodPois.length} 个点位）</h3>
     <div class="poi-grid">${foodPois.map((p) => renderPoiCard(p)).join('')}</div>`
  );
}

function renderAtlas(city) {
  const categories = ['all', ...new Set(city.pois.map((p) => p.subCategory))];
  let list = filterByZoneAndSearch(city.pois, ['name', 'description', 'subCategory', 'phone']);
  if (state.poiCategory !== 'all') {
    list = list.filter((p) => p.subCategory === state.poiCategory);
  }
  if (state.commuteFilter === 'walk') {
    list = list.filter((p) => p.distance_m !== null && p.distance_m <= 1500);
  } else if (state.commuteFilter === 'ebike_near') {
    list = list.filter((p) => p.distance_m !== null && p.distance_m <= 5000);
  } else if (state.commuteFilter === 'ebike_10km') {
    list = list.filter((p) => p.distance_m !== null && p.distance_m <= 10000);
  }

  return `
    <div class="zone-strip">
      <button class="pill ${state.commuteFilter === 'all' ? 'active' : ''}" data-commute="all">全部距离</button>
      <button class="pill ${state.commuteFilter === 'walk' ? 'active' : ''}" data-commute="walk">步行圈 ≤1.5km</button>
      <button class="pill ${state.commuteFilter === 'ebike_near' ? 'active' : ''}" data-commute="ebike_near">电驴15分内 ≤5km</button>
      <button class="pill ${state.commuteFilter === 'ebike_10km' ? 'active' : ''}" data-commute="ebike_10km">电驴30分内 ≤10km</button>
    </div>
    <div class="zone-strip">
      ${categories
        .map(
          (cat) => `
        <button class="pill ${state.poiCategory === cat ? 'active' : ''}" data-poicat="${esc(cat)}">
          ${cat === 'all' ? `全部分类 (${city.pois.length})` : esc(cat)}
        </button>`
        )
        .join('')}
    </div>
    <div class="poi-grid">
      ${list.map((p) => renderPoiCard(p)).join('')}
    </div>
  `;
}

function renderCityWorkspace() {
  const city = state.currentCity;
  const activeZone = city.zones.find((z) => z.id === state.selectedZoneId) || city.zones[0];

  let tabContent = '';
  if (state.activeTab === 'jobs') tabContent = renderJobs(city);
  else if (state.activeTab === 'housing') tabContent = renderHousing(city);
  else if (state.activeTab === 'life') tabContent = renderLife(city);
  else tabContent = renderAtlas(city);

  appEl.innerHTML = `
    <section class="city-banner">
      <div>
        <h2>${esc(city.name)} · ${esc(city.archetype)}</h2>
        <div class="meta">${esc(city.tagline)} ｜ 读完全免费 · 拒绝中介广告</div>
      </div>
      <div class="tags">
        <span class="tag green">点位 ${city.stats.pois}</span>
        <span class="tag amber">招聘 ${city.stats.jobs}</span>
        <span class="tag blue">住宿 ${city.stats.housing}</span>
        <span class="tag">分享 ${city.stats.life}</span>
      </div>
    </section>

    <div class="zone-strip">
      <button class="pill ${state.selectedZoneId === 'all' ? 'active' : ''}" data-zone-filter="all">全部片区 (${city.zones.length})</button>
      ${city.zones
        .map(
          (z) => `
        <button class="pill ${state.selectedZoneId === z.id ? 'active' : ''}" data-zone-filter="${esc(z.id)}">
          ${esc(z.name)} (${z.stats.total})
        </button>`
        )
        .join('')}
    </div>

    ${
      activeZone && activeZone.summary
        ? `<div class="summary-callout"><strong>片区画像（${esc(activeZone.name)}）：</strong>${esc(activeZone.summary)}</div>`
        : ''
    }

    <div class="tabs">
      <button class="tab ${state.activeTab === 'jobs' ? 'active' : ''}" data-tab="jobs">招聘 (${city.stats.jobs})</button>
      <button class="tab ${state.activeTab === 'housing' ? 'active' : ''}" data-tab="housing">住宿 (${city.stats.housing})</button>
      <button class="tab ${state.activeTab === 'life' ? 'active' : ''}" data-tab="life">吃喝玩乐 (${city.stats.life})</button>
      <button class="tab ${state.activeTab === 'atlas' ? 'active' : ''}" data-tab="atlas">全部地址图谱 (${city.stats.pois})</button>
    </div>

    <div class="toolbar">
      <input class="search-input" id="searchInput" value="${esc(state.search)}" placeholder="免费搜索厂名、路名、餐馆、电话、五险一金、公交站..." />
    </div>

    <div id="tabBody">${tabContent}</div>
  `;

  appEl.querySelectorAll('[data-zone-filter]').forEach((el) => {
    el.addEventListener('click', () => {
      state.selectedZoneId = el.dataset.zoneFilter;
      render();
    });
  });

  appEl.querySelectorAll('[data-tab]').forEach((el) => {
    el.addEventListener('click', () => {
      state.activeTab = el.dataset.tab;
      render();
    });
  });

  appEl.querySelectorAll('[data-poicat]').forEach((el) => {
    el.addEventListener('click', () => {
      state.poiCategory = el.dataset.poicat;
      render();
    });
  });

  appEl.querySelectorAll('[data-commute]').forEach((el) => {
    el.addEventListener('click', () => {
      state.commuteFilter = el.dataset.commute;
      render();
    });
  });

  const searchInput = document.getElementById('searchInput');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      state.search = e.target.value;
      render();
      const refreshed = document.getElementById('searchInput');
      if (refreshed) {
        refreshed.focus();
        refreshed.setSelectionRange(refreshed.value.length, refreshed.value.length);
      }
    });
  }

  appEl.querySelectorAll('[data-unlock]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.unlockedIds.add(btn.dataset.unlock);
      toast('已免费展开联系方式');
      render();
    });
  });
}

function render() {
  if (!state.currentCity) renderCityPicker();
  else renderCityWorkspace();
}

document.getElementById('btnPolicy').addEventListener('click', () => {
  document.getElementById('policyModal').hidden = false;
});

document.getElementById('btnGitLog').addEventListener('click', async () => {
  const res = await api('./api/git-history.json');
  const body = document.getElementById('gitLogBody');
  body.innerHTML = res.commits.length
    ? res.commits
        .map(
          (c) => `
      <div class="git-item">
        <span class="git-hash">${esc(c.hash)}</span>
        <strong>${esc(c.message)}</strong>
        <div style="font-size:11px;color:var(--ink-muted);margin-top:2px;">${esc(c.date)} · ${esc(c.author)}</div>
      </div>`
        )
        .join('')
    : '<p>暂无更新日志。</p>';
  document.getElementById('gitModal').hidden = false;
});

document.getElementById('btnSwitchCity').addEventListener('click', goHome);
document.getElementById('brandHome').addEventListener('click', goHome);
document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById(btn.dataset.close).hidden = true;
  });
});

loadCities();

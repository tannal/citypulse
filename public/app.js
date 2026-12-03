const state = {
  cities: [],
  currentCity: null,
  selectedZoneId: 'all',
  activeTab: 'jobs', // jobs | housing | life | atlas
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
  const res = await api('/api/cities');
  state.cities = res.cities;
  populateCitySelects();
  render();
}

async function openCity(cityId) {
  const city = await api(`/api/cities/${cityId}`);
  state.currentCity = city;
  state.selectedZoneId = 'all';
  state.activeTab = city.jobs.length > 0 ? 'jobs' : 'atlas';
  state.poiCategory = 'all';
  state.search = '';
  document.getElementById('btnSwitchCity').style.display = 'inline-block';
  populateZoneSelect(city);
  render();
}

function goHome() {
  state.currentCity = null;
  document.getElementById('btnSwitchCity').style.display = 'none';
  loadCities();
}

function populateCitySelects() {
  const opts = state.cities
    .map((c) => `<option value="${esc(c.id)}">${esc(c.name)}（${esc(c.province)}）</option>`)
    .join('');
  document.getElementById('pubCity').innerHTML = opts;
  document.getElementById('ingestCity').innerHTML = opts;
}

function populateZoneSelect(city) {
  const sel = document.getElementById('pubZone');
  if (!city || !city.zones.length) {
    sel.innerHTML = `<option value="general">默认片区</option>`;
    return;
  }
  sel.innerHTML = city.zones
    .map((z) => `<option value="${esc(z.id)}">${esc(z.name)}</option>`)
    .join('');
}

function renderCityPicker() {
  const cards = state.cities
    .map(
      (c) => `
    <div class="city-card" data-city="${esc(c.id)}">
      <div class="city-card-head">
        <span class="city-name">${esc(c.name)}</span>
        <span class="city-status ${c.status === 'active' ? 'active' : 'pilot'}">
          ${c.status === 'active' ? '已跑通样板' : '试点建档中'}
        </span>
      </div>
      <div class="city-tagline">${esc(c.tagline)}</div>
      <div class="tags">
        <span class="tag green">${esc(c.archetype)}</span>
        <span class="tag">区号 ${esc(c.code)}</span>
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
      <h1>选择你的城市：招聘 · 住宿 · 吃喝玩乐，就这么简单</h1>
      <p>平台用每日百篇 3 公里本地 Markdown 图谱冷启动，后期由本地打工人与居民社区共建。每一条点位、内推、租房和真实评价都是文件系统里的 .md 文件，由 Git 全程版本记录。</p>
      <div class="hero-badges">
        <span class="hero-badge">首批 4 城：东莞 · 昆明 · 深圳 · 天津</span>
        <span class="hero-badge">商业化首站：C2C 老乡内推 / 直招市场</span>
        <span class="hero-badge">全国架构：可扩展至 693+ 城市</span>
      </div>
    </section>
    <div class="city-grid">${cards}</div>
    <div class="roadmap-box">
      <strong>全国 693 城扩展机制：</strong> 任何城市只需新增 <code>data/cities/&lt;city&gt;/city.md</code> 并通过右上角「+ 投喂 Markdown」倒入该城 3 公里生活圈文档，即可秒级上线该城的全部点位、C2C 招聘、住宿与吃喝玩乐频道。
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
    return `<div class="card"><p>当前片区还没有招聘信息。点击上方「+ 发布信息」发布第一条 C2C 内推或直招！</p></div>`;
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
        ${j.bounty ? `<div class="bounty-bar">C2C 亮点：${esc(j.bounty)}</div>` : ''}
        <div class="tags">
          <span class="tag green">${j.type === 'referral' ? '老乡内推' : '直招'}</span>
          ${j.verified ? `<span class="tag blue">已核验</span>` : ''}
          ${(j.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
        </div>
        <div class="card-body">${esc(j.body)}</div>
        <div class="card-foot">
          <span>${esc(j.author)} · ${esc(j.zoneName)}</span>
          ${
            unlocked
              ? `<strong style="color:var(--primary)">${esc(j.contact_raw)}</strong>`
              : `<button class="btn btn-primary btn-sm" data-unlock="${esc(j.id)}">解锁联系方式（C2C）</button>`
          }
        </div>
      </article>`;
    })
    .join('')}</div>`;
}

function renderHousing(city) {
  const list = filterByZoneAndSearch(city.housing, ['title', 'location', 'poi_ref', 'body', 'price']);
  if (!list.length) {
    return `<div class="card"><p>当前片区还没有住宿信息。欢迎房东直租或打工人发合租帖！</p></div>`;
  }
  return `<div class="card-list">${list
    .map((h) => {
      const unlocked = state.unlockedIds.has(h.id);
      return `
      <article class="card">
        <div class="card-top">
          <h3 class="card-title">${esc(h.title)}</h3>
          <span class="price-tag">${esc(h.price || '面议')}</span>
        </div>
        <div class="tags">
          <span class="tag green">${h.type === 'roommate' ? '找合租' : '直租'}</span>
          ${h.deposit ? `<span class="tag amber">${esc(h.deposit)}</span>` : ''}
          ${(h.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
        </div>
        <div class="card-body">${esc(h.body)}</div>
        <div class="card-foot">
          <span>${esc(h.location || h.zoneName)} · ${esc(h.author)}</span>
          ${
            unlocked
              ? `<strong style="color:var(--primary)">${esc(h.contact_raw)}</strong>`
              : `<button class="btn btn-primary btn-sm" data-unlock="${esc(h.id)}">解锁房东/室友联系</button>`
          }
        </div>
      </article>`;
    })
    .join('')}</div>`;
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

  const foodHtml = `
    <h3 style="margin:0 0 10px;">周边餐饮、便利店与公园（解析自 Markdown 图谱 · ${foodPois.length} 个）</h3>
    <div class="poi-grid">
      ${foodPois.map((p) => renderPoiCard(p)).join('')}
    </div>
  `;

  return shareHtml + foodHtml;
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
        <div style="display:flex;gap:6px;">
          ${
            p.group === 'factory'
              ? `<button class="btn btn-outline btn-sm" data-quick-job="${esc(p.name)}" data-zone="${esc(p.zoneId)}">发内推/招工${p.linkedJobs ? ` (${p.linkedJobs})` : ''}</button>`
              : `<button class="btn btn-ghost btn-sm" data-quick-life="${esc(p.name)}" data-zone="${esc(p.zoneId)}">写真实评价</button>`
          }
        </div>
      </div>
    </div>
  `;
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
        <div class="meta">${esc(city.tagline)} ｜ C2C 切入点：${esc(city.c2c_focus)}</div>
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
      <input class="search-input" id="searchInput" value="${esc(state.search)}" placeholder="搜索厂名、路名、餐馆、岗位、五险一金、公交站..." />
    </div>

    <div id="tabBody">${tabContent}</div>
  `;

  // Bind events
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
      toast('已解锁真实联系方式（原型模式免费体验）');
      render();
    });
  });

  appEl.querySelectorAll('[data-quick-job]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openPublishModal({
        kind: 'jobs',
        poi_ref: btn.dataset.quickJob,
        zoneId: btn.dataset.zone,
      });
    });
  });

  appEl.querySelectorAll('[data-quick-life]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openPublishModal({
        kind: 'life',
        poi_ref: btn.dataset.quickLife,
        zoneId: btn.dataset.zone,
      });
    });
  });
}

function render() {
  if (!state.currentCity) renderCityPicker();
  else renderCityWorkspace();
}

// Modals & Forms
function updatePublishDynamicFields() {
  const kind = document.getElementById('pubKind').value;
  const box = document.getElementById('pubDynamicFields');
  if (kind === 'jobs') {
    box.innerHTML = `
      <label>薪资范围 <input name="salary" placeholder="如：5800-7200元/月" /></label>
      <label>C2C 内推/返费说明 <input name="bounty" placeholder="如：入职满30天平分600元内推奖" /></label>
      <label>类型
        <select name="type">
          <option value="referral">老乡内推 / 带进厂</option>
          <option value="direct">企业/门店直招</option>
        </select>
      </label>
      <label>联系方式（解锁后可见） <input name="contact" placeholder="微信或电话" /></label>
    `;
  } else if (kind === 'housing') {
    box.innerHTML = `
      <label>月租 <input name="price" placeholder="如：650元/月" /></label>
      <label>押付方式 <input name="deposit" placeholder="如：押一付一" /></label>
      <label>类型
        <select name="type">
          <option value="rent">房东直租</option>
          <option value="roommate">找合租室友</option>
        </select>
      </label>
      <label>联系方式 <input name="contact" placeholder="微信或电话" /></label>
    `;
  } else {
    box.innerHTML = `
      <label>分类 <input name="category" value="避坑与吃喝" /></label>
      <label>真实评分（1-5） <input name="rating" type="number" step="0.1" min="1" max="5" value="4.5" /></label>
    `;
  }
}

function openPublishModal(preset = {}) {
  const modal = document.getElementById('publishModal');
  if (state.currentCity) {
    document.getElementById('pubCity').value = state.currentCity.id;
    populateZoneSelect(state.currentCity);
  }
  if (preset.zoneId) document.getElementById('pubZone').value = preset.zoneId;
  if (preset.kind) document.getElementById('pubKind').value = preset.kind;
  document.getElementById('pubPoiRef').value = preset.poi_ref || '';
  updatePublishDynamicFields();
  modal.hidden = false;
}

document.getElementById('pubKind').addEventListener('change', updatePublishDynamicFields);
document.getElementById('pubCity').addEventListener('change', async (e) => {
  const c = await api(`/api/cities/${e.target.value}`);
  populateZoneSelect(c);
});

document.getElementById('publishForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = Object.fromEntries(fd.entries());
  try {
    const res = await api(`/api/cities/${payload.cityId}/${payload.kind}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    document.getElementById('publishModal').hidden = true;
    e.target.reset();
    toast(`已写入 ${res.filePath} (Git ${res.git.hash || 'saved'})`);
    await openCity(payload.cityId);
    state.activeTab = payload.kind;
    render();
  } catch (err) {
    toast(`发布失败：${err.message}`);
  }
});

// Ingest Modal
document.getElementById('btnIngest').addEventListener('click', () => {
  if (state.currentCity) document.getElementById('ingestCity').value = state.currentCity.id;
  document.getElementById('ingestPreview').hidden = true;
  document.getElementById('ingestModal').hidden = false;
});

document.getElementById('btnPreviewIngest').addEventListener('click', async () => {
  const rawMarkdown = document.getElementById('ingestRaw').value;
  if (!rawMarkdown.trim()) return toast('请先粘贴 Markdown 内容');
  try {
    const parsed = await api('/api/ingest/preview', {
      method: 'POST',
      body: JSON.stringify({ rawMarkdown }),
    });
    const box = document.getElementById('ingestPreview');
    box.hidden = false;
    box.innerHTML = `
      <strong>解析成功：共识别 ${parsed.stats.total} 个点位</strong>
      （工厂/企业 ${parsed.stats.factory} · 餐饮/店铺 ${parsed.stats.food_shop} · 生活配套 ${parsed.stats.amenity}）
      ${parsed.summary ? `<div style="margin-top:6px;">片区画像：${esc(parsed.summary)}</div>` : ''}
    `;
  } catch (err) {
    toast(`解析失败：${err.message}`);
  }
});

document.getElementById('ingestForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = Object.fromEntries(fd.entries());
  try {
    const res = await api('/api/ingest', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    document.getElementById('ingestModal').hidden = true;
    e.target.reset();
    toast(`入库成功！识别 ${res.stats.total} 个点位，Git ${res.git.hash || 'saved'}`);
    await openCity(payload.cityId);
    state.selectedZoneId = res.zoneId;
    state.activeTab = 'atlas';
    render();
  } catch (err) {
    toast(`入库失败：${err.message}`);
  }
});

// Git Log Modal
document.getElementById('btnGitLog').addEventListener('click', async () => {
  const res = await api('/api/git/history?limit=20');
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
    : '<p>暂无 Git 提交记录。</p>';
  document.getElementById('gitModal').hidden = false;
});

// Global buttons & close handlers
document.getElementById('btnPublish').addEventListener('click', () => openPublishModal());
document.getElementById('btnSwitchCity').addEventListener('click', goHome);
document.getElementById('brandHome').addEventListener('click', goHome);
document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById(btn.dataset.close).hidden = true;
  });
});

// Boot
loadCities();

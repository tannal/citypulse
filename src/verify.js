const assert = require('assert');
const http = require('http');
const store = require('./store');
const server = require('./server');

function requestJson(port, path, method = 'GET', body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers: body ? { 'Content-Type': 'application/json' } : {},
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, json: JSON.parse(data) });
          } catch (e) {
            reject(new Error(`Invalid JSON (${res.statusCode}): ${data.slice(0, 200)}`));
          }
        });
      }
    );
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function run() {
  // 1. Verify filesystem & parser directly on Dongguan / shijie-juzhou
  const dg = store.loadCity('dongguan');
  assert(dg, 'Dongguan city must load');
  assert(dg.pois.length >= 100, `Expected >= 100 parsed POIs in Juzhou, got ${dg.pois.length}`);
  assert(dg.stats.factories >= 35, `Expected >= 35 factories/offices, got ${dg.stats.factories}`);
  assert(dg.stats.food_shops >= 20, `Expected >= 20 food/shops, got ${dg.stats.food_shops}`);
  assert(dg.stats.amenities >= 40, `Expected >= 40 amenities, got ${dg.stats.amenities}`);
  assert(dg.jobs.length >= 3, 'Expected seeded C2C jobs');
  assert(dg.housing.length >= 2, 'Expected seeded housing');
  assert(dg.life.length >= 1, 'Expected seeded local life guide');

  const molex3 = dg.pois.find((p) => p.name.includes('莫仕连接器有限公司(三厂)'));
  assert(molex3, 'Molex 3 factory POI must be parsed');
  assert.strictEqual(molex3.distance_m, 552, 'Molex 3 distance should be 552m');
  assert(molex3.highlights.includes('五险一金'), 'Molex 3 should extract 五险一金');
  assert(molex3.linkedJobs >= 1, 'Molex 3 should cross-link its C2C job');

  // 2. Verify HTTP API
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const citiesRes = await requestJson(port, '/api/cities');
    assert.strictEqual(citiesRes.status, 200);
    assert.strictEqual(citiesRes.json.cities.length, 4, 'Should list all 4 pilot cities');

    const dgRes = await requestJson(port, '/api/cities/dongguan');
    assert.strictEqual(dgRes.status, 200);
    assert.strictEqual(dgRes.json.pois.length, dg.pois.length);

    const gitRes = await requestJson(port, '/api/git/history');
    assert.strictEqual(gitRes.status, 200);
    assert(gitRes.json.commits.length >= 1, 'Git history should have at least 1 commit');

    // 3. Verify server is strictly read-only (non-GET returns 405)
    const writeBlocked = await requestJson(port, '/api/cities/dongguan/jobs', 'POST', {
      title: 'test',
    });
    assert.strictEqual(writeBlocked.status, 405, 'Server must reject writes with 405');

    console.log('VERIFICATION PASSED');
    console.log(
      JSON.stringify(
        {
          mode: citiesRes.json.mode,
          pilot_cities: citiesRes.json.cities.map((c) => `${c.name}(${c.stats.pois} POIs)`),
          juzhou_stats: dg.zones[0].stats,
          sample_poi: {
            name: molex3.name,
            distance: molex3.distance_text,
            ebike_mins: molex3.ebike_mins,
            highlights: molex3.highlights,
            linkedJobs: molex3.linkedJobs,
          },
          public_write_status: writeBlocked.status,
          git_commits: gitRes.json.commits.length,
        },
        null,
        2
      )
    );
  } finally {
    server.close();
  }
}

run().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});

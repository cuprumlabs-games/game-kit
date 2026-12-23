import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const wf = JSON.parse(readFileSync(new URL('../tools/n8n-telemetry.json', import.meta.url), 'utf8'));
const sql = readFileSync(new URL('../tools/telemetry.sql', import.meta.url), 'utf8');
const node = (name) => wf.nodes.find((n) => n.name === name);

test('n8n workflow stays importable: unique nodes, connections point to existing nodes', () => {
  assert.equal(typeof wf.name, 'string');
  const names = wf.nodes.map((n) => n.name);
  const ids = wf.nodes.map((n) => n.id);
  assert.equal(new Set(names).size, names.length);
  assert.equal(new Set(ids).size, ids.length);
  for (const n of wf.nodes) {
    assert.ok(n.type && n.typeVersion && Array.isArray(n.position) && n.parameters, n.name);
  }
  for (const [from, out] of Object.entries(wf.connections)) {
    assert.ok(names.includes(from), from);
    for (const branch of out.main) for (const c of branch) assert.ok(names.includes(c.node), `${from} → ${c.node}`);
  }
});

test('ads_state alert: flagged in Validate & Flatten, deduplicated per game+version in Postgres', () => {
  // run the Code node with a fake $input
  const run = (body) => new Function('$input', node('Validate & Flatten').parameters.jsCode)({ first: () => ({ json: { body } }) });
  const base = { game: 'hexpile', version: '1.2.0', install: 'u1', platform: 'android' };
  const rows = run({
    ...base,
    events: [
      { t: 1, name: 'ads_state', props: { status: 'unavailable: no AdMob plugin' } },
      { t: 2, name: 'ads_state', props: { status: 'demo' } },
      { t: 3, name: 'ads_state', props: { status: 'admob' } },
      { t: 4, name: 'ads_state', props: { status: 'admob, consent: Publisher misconfiguration' } },
      { t: 5, name: 'level_start', props: { status: 'unavailable' } }
    ]
  }).map((r) => r.json);
  assert.deepEqual(rows.map((r) => r.isAdsAlert), [true, true, false, false, false]);
  assert.equal(rows[0].adsStatus, 'unavailable: no AdMob plugin');
  assert.ok(rows.every((r) => r._valid));

  const c = wf.connections;
  assert.ok(c['Valid Payload?'].main[0].some((x) => x.node === 'IF Ads Not Working'));
  assert.equal(c['IF Ads Not Working'].main[0][0].node, 'Insert New Ads Alert');
  assert.equal(c['Insert New Ads Alert'].main[0][0].node, 'Telegram Ads Alert');
  const q = node('Insert New Ads Alert').parameters.query;
  assert.match(q, /INSERT INTO cl_seen_alerts/);
  assert.match(q, /ON CONFLICT \(game, version, kind\) DO NOTHING/);
  assert.match(q, /RETURNING/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS cl_seen_alerts/);
  assert.match(sql, /PRIMARY KEY \(game, version, kind\)/);
});

test('stats webhook includes a 7-day ads_state summary per game and version', () => {
  const q = node('Query Stats').parameters.query;
  assert.match(q, /name = 'ads_state'/);
  assert.match(q, /INTERVAL '7 days'/);
  assert.match(q, /GROUP BY game, version/);
  assert.match(q, /'ads_state_7d'/);
});

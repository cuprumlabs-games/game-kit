import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = JSON.parse(readFileSync(new URL('../tools/n8n-telemetry.json', import.meta.url), 'utf8'));
const sql = readFileSync(new URL('../tools/telemetry.sql', import.meta.url), 'utf8');
const byName = new Map(workflow.nodes.map((n) => [n.name, n]));

function runValidate(body) {
  const code = byName.get('Validate & Flatten').parameters.jsCode;
  const $input = { first: () => ({ json: { body } }) };
  return new Function('$input', code)($input).map((r) => r.json);
}

const SESSION = '0b7f3a52-3c1e-4d7a-9b1e-2f4c6a8d0e11';

test('n8n workflow is importable: unique names/ids, connections point at existing nodes', () => {
  assert.equal(typeof workflow.name, 'string');
  assert.ok(Array.isArray(workflow.nodes));
  assert.equal(byName.size, workflow.nodes.length);
  assert.equal(new Set(workflow.nodes.map((n) => n.id)).size, workflow.nodes.length);
  for (const n of workflow.nodes) {
    assert.match(n.type, /^n8n-nodes-base\./);
    assert.equal(typeof n.typeVersion, 'number');
    assert.ok(Array.isArray(n.position) && n.position.length === 2);
  }
  for (const [from, { main }] of Object.entries(workflow.connections)) {
    assert.ok(byName.has(from), from);
    for (const out of main) for (const c of out) assert.ok(byName.has(c.node), c.node);
  }
});

test('validation accepts session (new) and install (transition), stores session', () => {
  const rows = runValidate({
    game: 'snapblok', version: '1.9.2', session: SESSION, platform: 'android',
    events: [{ t: Date.UTC(2026, 11, 23), name: 'level_complete', props: { level: 3 } }]
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0]._valid, true);
  assert.equal(rows[0].session, SESSION);
  assert.equal(rows[0].install, '');

  const legacy = runValidate({ game: 'g', install: SESSION, events: [{ t: 1, name: 'x' }] });
  assert.equal(legacy[0]._valid, true);
  assert.equal(legacy[0].session, '');
  assert.equal(legacy[0].install, SESSION);

  for (const bad of [
    { game: 'g', events: [{ t: 1, name: 'x' }] },
    { game: 'g', session: '', events: [{ t: 1, name: 'x' }] },
    { game: 'g', session: 'a b@c', events: [{ t: 1, name: 'x' }] },
    { game: 'g', session: 'x'.repeat(65), events: [{ t: 1, name: 'x' }] },
    { game: 'g', session: 42, events: [{ t: 1, name: 'x' }] }
  ]) {
    assert.equal(runValidate(bad)[0]._valid, false, JSON.stringify(bad));
  }

  const insert = byName.get('Insert cl_events').parameters;
  assert.match(insert.query, /\(ts, game, version, session, install, platform, name, props\)/);
  assert.match(insert.options.queryReplacement, /\$json\.session/);
});

test('stats count sessions instead of installs', () => {
  const q = byName.get('Query Stats').parameters.query;
  assert.match(q, /COUNT\(DISTINCT COALESCE\(NULLIF\(session, ''\), 'install:' \|\| install\)\)/);
  assert.doesNotMatch(q, /installs/);
  assert.doesNotMatch(q, /COUNT\(DISTINCT install\)/);
});

test('daily schedule deletes cl_events and cl_seen_errors older than 90 days', () => {
  const trigger = byName.get('Daily Retention');
  assert.equal(trigger.type, 'n8n-nodes-base.scheduleTrigger');
  assert.equal(trigger.parameters.rule.interval[0].field, 'days');
  assert.equal(trigger.parameters.rule.interval[0].daysInterval, 1);

  const chain = [];
  for (let name = 'Daily Retention'; name; ) {
    chain.push(name);
    name = workflow.connections[name]?.main?.[0]?.[0]?.node;
  }
  assert.deepEqual(chain, [
    'Daily Retention',
    'Delete Events > 90 Days',
    'Has cl_seen_errors.first_seen?',
    'IF first_seen Exists',
    'Delete Seen Errors > 90 Days'
  ]);
  assert.match(byName.get('Delete Events > 90 Days').parameters.query,
    /DELETE FROM cl_events WHERE ts < now\(\) - interval '90 days'/);
  assert.match(byName.get('Has cl_seen_errors.first_seen?').parameters.query, /column_name = 'first_seen'/);
  assert.match(byName.get('Delete Seen Errors > 90 Days').parameters.query,
    /DELETE FROM cl_seen_errors WHERE first_seen < now\(\) - interval '90 days'/);
});

test('telemetry.sql is idempotent and migrates the session column', () => {
  const statements = sql.replace(/--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean);
  for (const st of statements) {
    if (/^CREATE /i.test(st)) assert.match(st, /IF NOT EXISTS/i, st);
    if (/ADD COLUMN/i.test(st)) assert.match(st, /ADD COLUMN IF NOT EXISTS/i, st);
    assert.doesNotMatch(st, /^(DROP|DELETE|TRUNCATE|INSERT)/i, st);
  }
  assert.ok(statements.some((s) => /ALTER TABLE cl_events ADD COLUMN IF NOT EXISTS session TEXT NOT NULL DEFAULT ''/.test(s)));
  assert.ok(statements.some((s) => /CREATE INDEX IF NOT EXISTS idx_cl_events_ts\s+ON cl_events \(ts\)/.test(s)));
});

test('workflow does not keep execution data (request headers would contain the client IP)', () => {
  assert.equal(workflow.settings.saveDataSuccessExecution, 'none');
  assert.equal(workflow.settings.saveDataErrorExecution, 'none');
  assert.equal(workflow.settings.saveManualExecutions, false);
});

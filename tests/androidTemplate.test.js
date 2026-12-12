import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const templatePath = new URL('../templates/android.yml', import.meta.url);
const yml = readFileSync(templatePath, 'utf8');

test('templates/android.yml has valid basic YAML indentation without tabs', () => {
  const lines = yml.split('\n');
  for (const [idx, line] of lines.entries()) {
    assert.equal(line.includes('\t'), false, `Line ${idx + 1} must not contain tabs`);
  }
  assert.match(yml, /^name:\s+Android$/m);
  assert.match(yml, /^on:\s*$/m);
  assert.match(yml, /^jobs:\s*$/m);
  assert.match(yml, /^\s{2}build:\s*$/m);
  assert.match(yml, /^\s{4}steps:\s*$/m);
});

test('templates/android.yml uploads Debug APK only on pull_request and workflow_dispatch with 2-day retention', () => {
  assert.match(
    yml,
    /- name: Upload Debug APK\n\s+id: upload-debug-apk\n\s+if: github\.event_name == 'pull_request' \|\| github\.event_name == 'workflow_dispatch'\n\s+continue-on-error: true\n\s+uses: actions\/upload-artifact@v5\n\s+with:\n\s+name: [^\n]*debug-apk\n\s+path: android\/app\/build\/outputs\/apk\/debug\/\*\.apk\n\s+retention-days: 2/
  );
});

test('templates/android.yml uploads Release AAB with HAS_KEYSTORE guard and 7-day retention', () => {
  assert.match(
    yml,
    /- name: Upload Release AAB\n\s+id: upload-release-aab\n\s+if: env\.HAS_KEYSTORE == 'true'\n\s+continue-on-error: true\n\s+uses: actions\/upload-artifact@v5\n\s+with:\n\s+name: [^\n]*release-aab\n\s+path: android\/app\/build\/outputs\/bundle\/release\/\*\.aab\n\s+retention-days: 7/
  );
  assert.equal(yml.includes('actions/upload-artifact@v4'), false);
});

test('templates/android.yml warns in GITHUB_STEP_SUMMARY when an upload fails and shell syntax is valid', () => {
  assert.match(
    yml,
    /if: steps\.upload-debug-apk\.outcome == 'failure' \|\| steps\.upload-release-aab\.outcome == 'failure'/
  );
  assert.match(yml, /\$GITHUB_STEP_SUMMARY/);

  const summaryBlock = yml.split('Warn on artifact upload failure')[1];
  const runMatch = summaryBlock.match(/run:\s*\|\n([\s\S]+)$/);
  assert.ok(runMatch, 'Expected multiline run block in warning step');
  const script = runMatch[1]
    .split('\n')
    .map((line) => line.replace(/^ {10}/, ''))
    .join('\n');

  execFileSync('bash', ['-n'], { input: script, encoding: 'utf8' });
});

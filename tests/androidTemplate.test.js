import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parseYaml } from './helpers-yaml.js';

const templatePath = new URL('../templates/android.yml', import.meta.url);
const yml = readFileSync(templatePath, 'utf8');

const workflow = parseYaml(yml);

test('templates/android.yml parses as valid YAML workflow with expected triggers and env', () => {
  assert.equal(workflow.name, 'Android');
  assert.deepEqual(workflow.on.push, { branches: ['main'], tags: ['v*'] });
  assert.deepEqual(workflow.on.pull_request, { branches: ['main'] });
  assert.equal(Object.hasOwn(workflow.on, 'workflow_dispatch'), true);
  assert.equal(workflow.jobs.build['runs-on'], 'ubuntu-latest');
  assert.equal(workflow.jobs.build['timeout-minutes'], 30);
  assert.ok(workflow.jobs.build.env.HAS_KEYSTORE);
  assert.ok(workflow.jobs.build.env.ADS_TESTING);
});

test('templates/android.yml uploads Debug APK only on pull_request and workflow_dispatch with 2-day retention', () => {
  const steps = workflow.jobs.build.steps;
  const debugBuild = steps.find((s) => s.name === 'Debug APK');
  assert.equal(
    debugBuild.if,
    "github.event_name == 'pull_request' || github.event_name == 'workflow_dispatch' || env.HAS_KEYSTORE != 'true'"
  );

  const debugUpload = steps.find((s) => s.name === 'Upload Debug APK');
  assert.ok(debugUpload);
  assert.equal(debugUpload.id, 'upload-debug-apk');
  assert.equal(
    debugUpload.if,
    "github.event_name == 'pull_request' || github.event_name == 'workflow_dispatch'"
  );
  assert.equal(debugUpload['continue-on-error'], true);
  assert.equal(debugUpload.uses, 'actions/upload-artifact@v5');
  assert.equal(debugUpload.with['retention-days'], 2);
  assert.equal(debugUpload.with.path, 'android/app/build/outputs/apk/debug/*.apk');
  assert.match(debugUpload.with.name, /debug-apk$/);
});

test('templates/android.yml builds and uploads Release AAB only on push (main/v* tags) with 7-day retention', () => {
  const steps = workflow.jobs.build.steps;
  const aabBuild = steps.find((s) => s.name === 'Release AAB (signed)');
  assert.ok(aabBuild);
  assert.equal(aabBuild.if, "github.event_name == 'push' && env.HAS_KEYSTORE == 'true'");

  const aabUpload = steps.find((s) => s.name === 'Upload Release AAB');
  assert.ok(aabUpload);
  assert.equal(aabUpload.id, 'upload-release-aab');
  assert.equal(aabUpload.if, "github.event_name == 'push' && env.HAS_KEYSTORE == 'true'");
  assert.equal(aabUpload['continue-on-error'], true);
  assert.equal(aabUpload.uses, 'actions/upload-artifact@v5');
  assert.equal(aabUpload.with['retention-days'], 7);
  assert.equal(aabUpload.with.path, 'android/app/build/outputs/bundle/release/*.aab');
  assert.match(aabUpload.with.name, /release-aab$/);

  assert.equal(
    steps.some((s) => typeof s.uses === 'string' && s.uses.startsWith('actions/upload-artifact@v4')),
    false
  );
});

test('templates/android.yml warns in GITHUB_STEP_SUMMARY when an upload fails and shell syntax is valid', () => {
  const steps = workflow.jobs.build.steps;
  const warnStep = steps.find((s) => s.name === 'Warn on artifact upload failure');
  assert.ok(warnStep);
  assert.equal(
    warnStep.if,
    "steps.upload-debug-apk.outcome == 'failure' || steps.upload-release-aab.outcome == 'failure'"
  );
  assert.equal(warnStep.env.DEBUG_APK_OUTCOME, '${{ steps.upload-debug-apk.outcome }}');
  assert.equal(warnStep.env.RELEASE_AAB_OUTCOME, '${{ steps.upload-release-aab.outcome }}');
  assert.match(warnStep.run, /\$GITHUB_STEP_SUMMARY/);

  execFileSync('bash', ['-n'], { input: warnStep.run, encoding: 'utf8' });
});

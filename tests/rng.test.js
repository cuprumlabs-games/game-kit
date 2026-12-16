import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32, hashSeed, shuffle, pick } from '../src/rng.js';
import * as indexExports from '../src/index.js';
import * as pkgRoot from 'game-kit';
import * as pkgRng from 'game-kit/rng';

test('mulberry32 produces deterministic [0, 1) floats matching Pourly/Pasjans', () => {
  const r1 = mulberry32(42);
  const r2 = mulberry32(42);
  const seq = Array.from({ length: 5 }, () => r1());
  assert.deepEqual(seq, [
    0.6011037519201636,
    0.44829055899754167,
    0.8524657934904099,
    0.6697340414393693,
    0.17481389874592423
  ]);
  assert.deepEqual(seq, Array.from({ length: 5 }, () => r2()));

  const r3 = mulberry32(1);
  for (let i = 0; i < 1000; i++) {
    const x = r3();
    assert.ok(x >= 0 && x < 1);
  }
});

test('hashSeed produces deterministic 32-bit unsigned ints and separates parts', () => {
  assert.equal(hashSeed('daily-2026-12-16'), 655671473);
  assert.equal(hashSeed('pourly', 1, 5), 3105062928);
  assert.notEqual(hashSeed('a', 'b'), hashSeed('ab'));
  const h = hashSeed('test', 123);
  assert.equal(h >>> 0, h);
});

test('shuffle returns a new shuffled array without mutating input', () => {
  const input = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const snapshot = input.slice();
  const out = shuffle(input, mulberry32(7));
  assert.deepEqual(input, snapshot);
  assert.deepEqual(out, [7, 6, 9, 2, 3, 4, 5, 8, 10, 1]);
  assert.deepEqual(shuffle(input, mulberry32(7)), out);
});

test('pick selects deterministically from array and handles empty arrays', () => {
  const items = ['a', 'b', 'c', 'd', 'e'];
  assert.equal(pick(items, mulberry32(99)), 'b');
  assert.equal(pick(items, mulberry32(99)), 'b');
  assert.equal(pick([], mulberry32(99)), undefined);
});

test('rng functions are exported from src/index.js, package root, and game-kit/rng', () => {
  for (const mod of [indexExports, pkgRoot, pkgRng]) {
    assert.equal(mod.mulberry32, mulberry32);
    assert.equal(mod.hashSeed, hashSeed);
    assert.equal(mod.shuffle, shuffle);
    assert.equal(mod.pick, pick);
  }
});

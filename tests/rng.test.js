import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32, hashSeed, hashSeedXor, shuffle, pick } from '../src/rng.js';
import * as indexExports from '../src/index.js';
import * as pkgRoot from 'game-kit';
import * as pkgRng from 'game-kit/rng';

test('mulberry32 produces deterministic [0, 1) floats matching Pourly/Wordrift/Pasjans', () => {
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

  // Wordrift createRng(1442239066) golden values (seed = Wordrift hashSeed(1, 42))
  const wr = mulberry32(1442239066);
  assert.deepEqual(Array.from({ length: 4 }, () => wr()), [
    0.06010831147432327,
    0.9458967086393386,
    0.022889380576089025,
    0.8669094834476709
  ]);

  const r3 = mulberry32(1);
  for (let i = 0; i < 1000; i++) {
    const x = r3();
    assert.ok(x >= 0 && x < 1);
  }
});

test('hashSeed produces deterministic 32-bit unsigned ints matching Pourly', () => {
  // Golden values verified against Pourly src/core/rng.js & levels.js
  assert.equal(hashSeed('pourly', 1, 5), 3105062928);
  assert.equal(hashSeed('pourly-daily', 1, '2026-12-16'), 955669933);
  assert.equal(hashSeed(3105062928, 'hidden'), 3674008011);
  assert.equal(hashSeed('daily-2026-12-16'), 655671473);
  assert.notEqual(hashSeed('a', 'b'), hashSeed('ab'));
  const h = hashSeed('test', 123);
  assert.equal(h >>> 0, h);
});

test('hashSeedXor produces deterministic 32-bit unsigned ints matching Wordrift', () => {
  // Golden values computed with Wordrift src/core/rng.js hashSeed(...parts)
  assert.equal(hashSeedXor('daily', '2026-12-16'), 3090700520);
  assert.equal(hashSeedXor(1, 42), 1442239066);
  assert.equal(hashSeedXor('pourly', 1, 5), 2242180205);
  assert.equal(hashSeedXor('pourly-daily', 1, '2026-12-16'), 3821767762);
  assert.equal(hashSeedXor(3105062928, 'hidden'), 359779727);
  assert.equal(hashSeedXor('daily-2026-12-16'), 2746013374);
  assert.notEqual(hashSeedXor('a', 'b'), hashSeedXor('ab'));
  const h = hashSeedXor('test', 123);
  assert.equal(h >>> 0, h);
});

test('hashSeed and hashSeedXor stay parity-locked with Pourly and Wordrift golden values', () => {
  // Pourly src/core/rng.js hashSeed(...parts)
  const pourly = [
    [['daily', '2026-12-16'], 702539652],
    [[1, 42], 2032034],
    [['pourly', 1, 5], 3105062928],
    [['pourly-daily', 1, '2026-12-16'], 955669933],
    [[3105062928, 'hidden'], 3674008011],
    [['daily-2026-12-16'], 655671473]
  ];
  for (const [args, expected] of pourly) assert.equal(hashSeed(...args), expected);

  // Wordrift src/core/rng.js hashSeed(...parts)
  const wordrift = [
    [['daily', '2026-12-16'], 3090700520],
    [[1, 42], 1442239066],
    [['pourly', 1, 5], 2242180205],
    [['pourly-daily', 1, '2026-12-16'], 3821767762],
    [[3105062928, 'hidden'], 359779727],
    [['daily-2026-12-16'], 2746013374]
  ];
  for (const [args, expected] of wordrift) assert.equal(hashSeedXor(...args), expected);
});

test('shuffle and pick match Pourly/Wordrift/Pasjans golden outputs without mutating input', () => {
  const input = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const snapshot = input.slice();
  const out = shuffle(input, mulberry32(7));
  assert.deepEqual(input, snapshot);
  assert.deepEqual(out, [7, 6, 9, 2, 3, 4, 5, 8, 10, 1]);
  assert.deepEqual(shuffle(input, mulberry32(7)), out);

  // Pasjans standardDeck (0..51) shuffledDeck(12345) first 8 cards
  const deck = Array.from({ length: 52 }, (_, i) => i);
  assert.deepEqual(shuffle(deck, mulberry32(12345)).slice(0, 8), [30, 22, 25, 31, 14, 46, 29, 4]);

  // Wordrift createRng(1442239066).shuffle(['A', 'K', 'O', 'T', 'S'])
  const letters = ['A', 'K', 'O', 'T', 'S'];
  assert.deepEqual(shuffle(letters, mulberry32(1442239066)), ['O', 'K', 'S', 'T', 'A']);
  assert.equal(pick(letters, mulberry32(1442239066)), 'A');
  assert.equal(pick(letters, mulberry32(42)), 'T');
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
    assert.equal(mod.hashSeedXor, hashSeedXor);
    assert.equal(mod.shuffle, shuffle);
    assert.equal(mod.pick, pick);
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { diversifyRadioTracks, hasCompatibleRadioGenre } from '../src/lib/radio.ts';

const track = (id, artist) => ({ id, artist, title: id });

test('interleaves available artists without losing tracks or repeating consecutive artists', () => {
  const seed = track('seed', 'Alpha');
  const input = [track('a1', 'Alpha'), track('a2', 'Alpha'), track('b1', 'Beta'), track('b2', 'Beta')];
  const diversified = diversifyRadioTracks(input, seed);
  assert.equal(diversified.length, input.length);
  assert.deepEqual(new Set(diversified.map((t) => t.id)), new Set(['a1', 'a2', 'b1', 'b2']));
  assert.equal(diversified[0].artist, 'Beta');
  for (let i = 1; i < diversified.length; i += 1) {
    assert.notEqual(diversified[i].artist, diversified[i - 1].artist);
  }
  assert.equal(input[0].id, 'a1');
});

test('keeps all tracks when artists are unavailable or identical', () => {
  const input = [track('a', 'Alpha'), track('b', ''), track('c', 'Alpha')];
  const diversified = diversifyRadioTracks(input, track('seed', 'Alpha'));
  assert.equal(diversified.length, 3);
  assert.deepEqual(new Set(diversified.map((t) => t.id)), new Set(['a', 'b', 'c']));
});

test('excludes conflicting known genres while allowing missing genre metadata', () => {
  const seed = { ...track('seed', 'Alpha'), genre: 'Electronic' };
  assert.equal(hasCompatibleRadioGenre(seed, { ...track('a', 'Beta'), genre: ' electronic ' }), true);
  assert.equal(hasCompatibleRadioGenre(seed, { ...track('b', 'Beta'), genre: 'Rock' }), false);
  assert.equal(hasCompatibleRadioGenre(seed, track('c', 'Beta')), true);
});

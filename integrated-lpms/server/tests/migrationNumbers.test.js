'use strict';

/** migrate.js refuses two migrations with the same number, except the known 016 pair. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { checkMigrationNumbers } = require('../migrate');

const dirWith = (names) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lpms-mig-'));
  for (const n of names) fs.writeFileSync(path.join(dir, n), 'module.exports = {};');
  return dir;
};

test('the real migrations folder passes (the 016 pair is known)', () => {
  assert.doesNotThrow(() => checkMigrationNumbers());
});

test('a new repeated number stops the run', () => {
  const dir = dirWith(['026_a.js', '027_b.js', '027_c.js']);
  assert.throws(() => checkMigrationNumbers(dir), /027_b\.js \+ 027_c\.js/);
});

test('the 016 pair is allowed; a file without a number is not', () => {
  assert.doesNotThrow(() => checkMigrationNumbers(dirWith(['016_x.js', '016_y.js'])));
  assert.throws(() => checkMigrationNumbers(dirWith(['add_column.js'])), /3-digit number/);
});

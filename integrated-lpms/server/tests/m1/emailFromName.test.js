'use strict';

/**
 * utils/emailFromName.js: names → firstname.surname@unc.edu.ph, the same rule as
 * client/src/shared/emailFromName.js (checked on the same names below).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { emailFromName, nameFirstLast } = require('../../utils/emailFromName');
const { schoolEmail } = require('../../utils/m1/schoolEmail');

const CASES = [
  ['Kristine San Lorenzo', 'kristine.sanlorenzo@unc.edu.ph'],
  ['DELA CRUZ, JUAN P.', 'juan.delacruz@unc.edu.ph'],
  ['Peña, Maria Santos', 'maria.pena@unc.edu.ph'],
  ['Ibañez, Jose Jr.', 'jose.ibanez@unc.edu.ph'],
  ['Juan dela Cruz', 'juan.delacruz@unc.edu.ph'],
  ['Juan de la Cruz', 'juan.delacruz@unc.edu.ph'],
  ['DE LOS SANTOS, PEDRO', 'pedro.delossantos@unc.edu.ph'],
  ['Ma. Teresa Sta. Ana', 'maria.staana@unc.edu.ph'],
  ['Sto. Domingo, Ana', 'ana.stodomingo@unc.edu.ph'],
  ['Dr. Maria Peña, Jr.', 'maria.pena@unc.edu.ph'],
  ['Engr. Ana Reyes, PhD', 'ana.reyes@unc.edu.ph'],
  ['Atty. Carlo Del Rosario III', 'carlo.delrosario@unc.edu.ph'],
  ['Prof. José Ibáñez', 'jose.ibanez@unc.edu.ph'],
  ['CRUZ, JUAN III', 'juan.cruz@unc.edu.ph'],
  ['Danila, June Arreb', 'june.danila@unc.edu.ph'],
  ['Madonna', ''],
  ['', ''],
];

test('names → UNC emails (ñ, particles, "SURNAME, FIRST", titles and suffixes)', () => {
  for (const [name, email] of CASES) assert.equal(emailFromName(name), email, name);
});

test('schoolEmail is the same rule (null when no email can be formed)', () => {
  assert.equal(schoolEmail('DELA CRUZ, JUAN P.'), 'juan.delacruz@unc.edu.ph');
  assert.equal(schoolEmail('Madonna'), null);
});

test('the client helper gives the same emails', async () => {
  const url = pathToFileURL(path.join(__dirname, '..', '..', '..', 'client', 'src', 'shared', 'emailFromName.js')).href;
  const client = await import(url);
  for (const [name] of CASES) assert.equal(emailFromName(name), client.emailFromName(name), name);
});

test('registrar "SURNAME, FIRST M." names are stored First M. Surname, proper case', () => {
  assert.equal(nameFirstLast('DELA CRUZ, JUAN P.'), 'Juan P. Dela Cruz');
  assert.equal(nameFirstLast('Peña, Maria Santos'), 'Maria Santos Peña');
  assert.equal(nameFirstLast('Ibañez, Jose Jr.'), 'Jose Ibañez Jr.');
  assert.equal(nameFirstLast('KRISTINE SAN LORENZO'), 'Kristine San Lorenzo');
  assert.equal(nameFirstLast('Kristine San Lorenzo'), 'Kristine San Lorenzo');
});

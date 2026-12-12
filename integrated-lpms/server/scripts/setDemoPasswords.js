'use strict';

/**
 * Demo only: in the current database, without a reset, give the two demo
 * faculty accounts the demo password 12345678 and their roles:
 *   Kristine San Lorenzo  Program Head + Instructor
 *   Edrian Lait           Dean + Instructor
 * Clears any temporary password, so they sign in straight away.
 *
 *   npm run demo:passwords
 */
const bcrypt = require('bcryptjs');
const db = require('../models');

const PASSWORD = '12345678';
const ACCOUNTS = [
  { email: 'kristine.sanlorenzo@unc.edu.ph', roles: ['Program Head', 'Instructor'] },
  { email: 'edrian.lait@unc.edu.ph', roles: ['Dean', 'Instructor'] },
];

(async () => {
  let failed = false;
  try {
    const hash = await bcrypt.hash(PASSWORD, 10);
    for (const acc of ACCOUNTS) {
      const user = await db.User.findOne({ where: { email: acc.email } });
      if (!user) {
        console.log(`${acc.email}: no account in this database (demo:prep removes it; uploading the faculty list makes it again). Skipped.`);
        failed = true;
        continue;
      }
      const current = Array.isArray(user.roles) ? user.roles : [user.role].filter(Boolean);
      const fields = { password_hash: hash, roles: [...new Set([...current, ...acc.roles])] };
      for (const [k, v] of Object.entries({ must_change_password: false, temp_password_expires_at: null, temp_password_issued_at: null })) {
        if (k in db.User.rawAttributes) fields[k] = v;
      }
      await user.update(fields);
      console.log(`${acc.email}: done (${fields.roles.join(' + ')}).`);
    }
  } catch (err) {
    console.error('Could not set the passwords:', err.message);
    failed = true;
  } finally {
    await db.sequelize.close().catch(() => {});
  }
  process.exit(failed ? 1 : 0);
})();

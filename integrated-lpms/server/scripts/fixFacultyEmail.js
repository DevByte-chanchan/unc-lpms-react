'use strict';

/**
 * Fix a mistyped email on a faculty record AND its LPMS account, in one go.
 *
 *   npm run fix:email -- <old email> <new email> ["Correct Name"]
 *   e.g. npm run fix:email -- christineharold.bite@unc.edu.ph christianharold.bite@unc.edu.ph "Christian Harold Bite"
 *
 * The account is changed only if that person hasn't signed in yet (still on a
 * temporary password). Then use "Send new temporary password" on the Faculty page.
 */
const db = require('../models');
const { normalizeEmail } = require('../utils/roles');

(async () => {
  const [oldArg, newArg, nameArg] = process.argv.slice(2);
  const oldEmail = normalizeEmail(oldArg || '');
  const newEmail = normalizeEmail(newArg || '');
  const name = nameArg ? String(nameArg).trim() : null;
  let code = 0;
  try {
    if (!oldEmail || !newEmail) throw new Error('Usage: npm run fix:email -- <old email> <new email> ["Correct Name"]');
    const faculty = await db.Faculty.findAll({ where: { email: oldEmail } });
    for (const f of faculty) await f.update({ email: newEmail, ...(name ? { name } : {}) });
    console.log(`Faculty records updated: ${faculty.length}`);

    const user = await db.User.findOne({ where: { email: oldEmail } });
    if (!user) {
      console.log('No LPMS account with the old email (nothing to change there).');
    } else if (!user.must_change_password) {
      console.log(`${user.name} has already signed in, so the account email was NOT changed.`);
      code = 1;
    } else {
      const clash = await db.User.findOne({ where: { email: newEmail } });
      if (clash && clash.user_id !== user.user_id) throw new Error(`${newEmail} already belongs to another account (${clash.name}).`);
      await user.update({ email: newEmail, ...(name ? { name } : {}) });
      console.log(`Account updated: ${user.name} <${newEmail}>. Now click "Send new temporary password" on the Faculty page.`);
    }
  } catch (err) {
    console.error(err.message);
    code = 1;
  } finally {
    await db.sequelize.close().catch(() => {});
  }
  process.exit(code);
})();

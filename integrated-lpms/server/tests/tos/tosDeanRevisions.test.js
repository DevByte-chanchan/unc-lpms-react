'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  BLOOM_ORDER,
  extractBloomTag,
  getAllowedCognitiveLevels,
  distributeCoPointsByHours,
} = require('../../utils/tos/bloomUtils');
const { checkNteEligibility } = require('../../controllers/tos/tosWorkflowController');

test('extractBloomTag strips bracketed Bloom level and returns clean description', () => {
  const res = extractBloomTag('[UNDERSTANDING] Explain fundamental Java syntax and arrays.');
  assert.equal(res.bloomLevel, 'Understanding');
  assert.equal(res.cleanDescription, 'Explain fundamental Java syntax and arrays.');

  const untagged = extractBloomTag('Develop a modular utility program.');
  assert.equal(untagged.bloomLevel, null);
  assert.equal(untagged.cleanDescription, 'Develop a modular utility program.');
});

test('getAllowedCognitiveLevels returns tagged level plus 1 level below across all 6 Bloom levels', () => {
  assert.deepEqual(getAllowedCognitiveLevels('Remembering'), ['Remembering']);
  assert.deepEqual(getAllowedCognitiveLevels('Understanding'), ['Remembering', 'Understanding']);
  assert.deepEqual(getAllowedCognitiveLevels('Applying'), ['Understanding', 'Applying']);
  assert.deepEqual(getAllowedCognitiveLevels('Analyzing'), ['Applying', 'Analyzing']);
  assert.deepEqual(getAllowedCognitiveLevels('Evaluating'), ['Analyzing', 'Evaluating']);
  assert.deepEqual(getAllowedCognitiveLevels('Creating'), ['Evaluating', 'Creating']);

  // Extracts directly from raw COAEP description when bloomLevel not passed explicitly
  assert.deepEqual(
    getAllowedCognitiveLevels({ id: 'ILO2', description: '[ANALYZING] Analyze relational database schemas.' }),
    ['Applying', 'Analyzing']
  );

  // Graceful fallback when untagged
  assert.deepEqual(getAllowedCognitiveLevels({ id: 'ILO1', description: 'Untagged ILO1 statement' }), ['Remembering', 'Understanding']);
  assert.deepEqual(getAllowedCognitiveLevels({ id: 'ILO2', description: 'Untagged ILO2 statement' }), ['Applying', 'Analyzing']);
  assert.deepEqual(getAllowedCognitiveLevels({ id: 'ILO3', description: 'Untagged ILO3 statement' }), ['Evaluating', 'Creating']);
  assert.equal(BLOOM_ORDER.length, 6);
});

test('distributeCoPointsByHours weights CO points proportionally by graded hours', () => {
  // Midterm: CO1 = 18h (20h minus 2h orientation), CO2 = 20h -> 47 / 53 on 100 pts
  assert.deepEqual(distributeCoPointsByHours(100, [18, 20]), [47, 53]);
  // Finals: CO3 = 20h, CO4 = 20h -> 50 / 50 on 100 pts
  assert.deepEqual(distributeCoPointsByHours(100, [20, 20]), [50, 50]);
  // Exact sum preservation on odd totals
  const odd = distributeCoPointsByHours(75, [18, 20]);
  assert.equal(odd.reduce((a, b) => a + b, 0), 75);
});

test('checkNteEligibility enforces exact Dean NTE eligibility matrix', () => {
  const deadline = new Date('2026-10-10T23:59:59Z');
  const beforeDeadline = new Date('2026-10-08T12:00:00Z');
  const afterDeadline = new Date('2026-10-12T12:00:00Z');

  // 1. Overdue unsubmitted (draft past deadline) -> ELIGIBLE
  const overdueDraft = checkNteEligibility({ status: 'draft', deadline, submittedAt: null, nteIssuedAt: null, now: afterDeadline });
  assert.equal(overdueDraft.eligible, true);
  assert.equal(overdueDraft.kind, 'overdue_unsubmitted');

  // 2. Draft BEFORE deadline -> NOT eligible
  const earlyDraft = checkNteEligibility({ status: 'draft', deadline, submittedAt: null, nteIssuedAt: null, now: beforeDeadline });
  assert.equal(earlyDraft.eligible, false);

  // 3. Overdue returned -> ELIGIBLE
  const overdueReturned = checkNteEligibility({ status: 'returned', deadline, submittedAt: beforeDeadline, nteIssuedAt: null, now: afterDeadline });
  assert.equal(overdueReturned.eligible, true);
  assert.equal(overdueReturned.kind, 'overdue_returned');

  // 4. Submitted LATE (pending) -> ELIGIBLE
  const latePending = checkNteEligibility({ status: 'pending', deadline, submittedAt: afterDeadline, nteIssuedAt: null, now: afterDeadline });
  assert.equal(latePending.eligible, true);
  assert.equal(latePending.kind, 'submitted_late');

  // 5. Submitted LATE (approved) -> ELIGIBLE
  const lateApproved = checkNteEligibility({ status: 'approved', deadline, submittedAt: afterDeadline, nteIssuedAt: null, now: afterDeadline });
  assert.equal(lateApproved.eligible, true);
  assert.equal(lateApproved.kind, 'submitted_late');

  // 6. On-time pending (even when today is after deadline!) -> NOT eligible
  const onTimePending = checkNteEligibility({ status: 'pending', deadline, submittedAt: beforeDeadline, nteIssuedAt: null, now: afterDeadline });
  assert.equal(onTimePending.eligible, false);

  // 7. On-time approved -> NOT eligible
  const onTimeApproved = checkNteEligibility({ status: 'approved', deadline, submittedAt: beforeDeadline, nteIssuedAt: null, now: afterDeadline });
  assert.equal(onTimeApproved.eligible, false);

  // 8. Duplicate NTE already issued -> NOT eligible
  const duplicateNte = checkNteEligibility({ status: 'draft', deadline, submittedAt: null, nteIssuedAt: afterDeadline, now: afterDeadline });
  assert.equal(duplicateNte.eligible, false);
});

test('Official blank UNC-FM-HR-45 NTE PDF asset is present and valid', () => {
  const pdfPath = path.join(__dirname, '..', '..', 'assets', 'UNC-FM-HR-45-Notice-to-Explain.pdf');
  assert.equal(fs.existsSync(pdfPath), true);
  const buf = fs.readFileSync(pdfPath);
  assert.ok(buf.length > 10000, 'NTE PDF should be non-empty');
  assert.equal(buf.subarray(0, 5).toString('ascii'), '%PDF-');
});

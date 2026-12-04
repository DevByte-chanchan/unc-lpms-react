'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  computeWorkflowState,
  collectStandingApprovals,
  validateWorkflowTransition,
} = require('../../utils/workflowRules');

test('PH approval persists when Library Director returns, Instructor resubmits, and Library Director approves -> advances to dean_review', () => {
  const logs = [
    { log_id: 1, actor_role: 'PROGRAM_HEAD', action_type: 'ASSIGNED', createdAt: '2026-12-04T06:56:54Z' },
    { log_id: 2, actor_role: 'INSTRUCTOR', action_type: 'SUBMITTED', createdAt: '2026-12-04T06:57:03Z' },
    { log_id: 3, actor_role: 'PROGRAM_HEAD', action_type: 'RETURNED', createdAt: '2026-12-04T06:57:32Z' },
    { log_id: 4, actor_role: 'INSTRUCTOR', action_type: 'SUBMITTED', createdAt: '2026-12-04T06:57:53Z' },
    { log_id: 5, actor_role: 'PROGRAM_HEAD', action_type: 'ACCEPTED', createdAt: '2026-12-04T06:58:08Z' },
    { log_id: 6, actor_role: 'LIBRARY_DIRECTOR', action_type: 'RETURNED', createdAt: '2026-12-04T06:58:56Z' },
    { log_id: 7, actor_role: 'INSTRUCTOR', action_type: 'SUBMITTED', createdAt: '2026-12-04T06:59:52Z' },
    { log_id: 8, actor_role: 'LIBRARY_DIRECTOR', action_type: 'ACCEPTED', createdAt: '2026-12-04T07:00:26Z' },
  ];

  const wf = computeWorkflowState(logs);
  assert.equal(wf.stage, 'dean_review');
  assert.equal(wf.programHeadStatus, 'Approved');
  assert.equal(wf.libraryStatus, 'Approved');
  assert.equal(wf.deanStatus, 'Pending');
  assert.equal(wf.canExport, true);

  assert.equal(validateWorkflowTransition({ stage: wf.stage, actorWorkflowRole: 'DEAN', actionType: 'ACCEPTED' }).ok, true);
  assert.equal(validateWorkflowTransition({ stage: wf.stage, actorWorkflowRole: 'DEAN', actionType: 'RETURNED' }).ok, true);

  const { accepted, lastSubmit } = collectStandingApprovals(logs);
  assert.equal(lastSubmit.log_id, 7);
  assert.equal(accepted.get('PROGRAM_HEAD')?.log_id, 5);
  assert.equal(accepted.get('LIBRARY_DIRECTOR')?.log_id, 8);
});

test('Library Director approval persists when PH returns, Instructor resubmits, and PH approves -> advances to dean_review', () => {
  const logs = [
    { log_id: 1, actor_role: 'INSTRUCTOR', action_type: 'SUBMITTED', createdAt: '2026-12-04T06:00:00Z' },
    { log_id: 2, actor_role: 'LIBRARY_DIRECTOR', action_type: 'ACCEPTED', createdAt: '2026-12-04T06:05:00Z' },
    { log_id: 3, actor_role: 'PROGRAM_HEAD', action_type: 'RETURNED', createdAt: '2026-12-04T06:10:00Z' },
    { log_id: 4, actor_role: 'INSTRUCTOR', action_type: 'SUBMITTED', createdAt: '2026-12-04T06:15:00Z' },
    { log_id: 5, actor_role: 'PROGRAM_HEAD', action_type: 'ACCEPTED', createdAt: '2026-12-04T06:20:00Z' },
  ];

  const wf = computeWorkflowState(logs);
  assert.equal(wf.stage, 'dean_review');
  assert.equal(wf.libraryStatus, 'Approved');
  assert.equal(wf.programHeadStatus, 'Approved');
  assert.equal(wf.deanStatus, 'Pending');
});

test('Dean return -> PH forward -> Instructor resubmit returns directly to dean_review with LD & PH approvals intact', () => {
  const logs = [
    { log_id: 1, actor_role: 'INSTRUCTOR', action_type: 'SUBMITTED', createdAt: '2026-12-04T06:00:00Z' },
    { log_id: 2, actor_role: 'LIBRARY_DIRECTOR', action_type: 'ACCEPTED', createdAt: '2026-12-04T06:05:00Z' },
    { log_id: 3, actor_role: 'PROGRAM_HEAD', action_type: 'ACCEPTED', createdAt: '2026-12-04T06:06:00Z' },
    { log_id: 4, actor_role: 'DEAN', action_type: 'RETURNED', createdAt: '2026-12-04T06:10:00Z' },
    { log_id: 5, actor_role: 'PROGRAM_HEAD', action_type: 'FORWARDED', createdAt: '2026-12-04T06:12:00Z' },
    { log_id: 6, actor_role: 'INSTRUCTOR', action_type: 'SUBMITTED', createdAt: '2026-12-04T06:20:00Z' },
  ];

  const wf = computeWorkflowState(logs);
  assert.equal(wf.stage, 'dean_review');
  assert.equal(wf.libraryStatus, 'Approved');
  assert.equal(wf.programHeadStatus, 'Approved');
  assert.equal(wf.deanStatus, 'Pending');
});

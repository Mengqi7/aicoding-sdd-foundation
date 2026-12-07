import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessEligibility } from '../src/core/eligibility.ts';
import type { EligibilityInput } from '../src/core/eligibility.ts';

function ready(): EligibilityInput {
  return {
    tasks: [{ id: 'b01', status: 'done' }],
    gates: [{ id: 'test', applicability: 'required', verdict: 'pass', freshness: 'current', reason: '' }],
  };
}

test('a completed task with a current required pass is eligible', () => {
  assert.deepEqual(assessEligibility(ready()), { allowed: true, blockers: [] });
});

test('an empty task list cannot be considered completed', () => {
  const input = ready();
  input.tasks = [];
  assert.deepEqual(assessEligibility(input), {
    allowed: false, blockers: [{ code: 'EMPTY_TASKS', subject: 'tasks' }],
  });
});

for (const status of ['todo', 'doing', 'blocked'] as const) {
  test(`a ${status} task prevents completion`, () => {
    const input = ready();
    input.tasks[0].status = status;
    assert.deepEqual(assessEligibility(input), {
      allowed: false, blockers: [{ code: 'TASKS_INCOMPLETE', subject: 'b01' }],
    });
  });
}

for (const verdict of ['fail', 'skipped'] as const) {
  test(`a required ${verdict} gate prevents eligibility`, () => {
    const input = ready();
    input.gates[0].verdict = verdict;
    assert.deepEqual(assessEligibility(input), {
      allowed: false,
      blockers: [{ code: verdict === 'fail' ? 'GATE_FAILED' : 'GATE_SKIPPED', subject: 'test' }],
    });
  });
}

for (const freshness of ['stale', 'missing'] as const) {
  test(`a ${freshness} pass is not eligible`, () => {
    const input = ready();
    input.gates[0].freshness = freshness;
    assert.deepEqual(assessEligibility(input), {
      allowed: false, blockers: [{ code: 'EVIDENCE_NOT_CURRENT', subject: 'test' }],
    });
  });
}

test('a required gate cannot declare itself not applicable', () => {
  const input = ready();
  input.gates[0].verdict = 'n/a';
  input.gates[0].reason = 'no object';
  assert.deepEqual(assessEligibility(input), {
    allowed: false, blockers: [{ code: 'INVALID_APPLICABILITY', subject: 'test' }],
  });
});

test('a policy-approved not-applicable gate requires an explicit reason', () => {
  const input = ready();
  input.gates[0] = {
    id: 'build', applicability: 'not_applicable', verdict: 'n/a', freshness: 'current', reason: 'documentation only',
  };
  assert.deepEqual(assessEligibility(input), { allowed: true, blockers: [] });
  input.gates[0].reason = '  ';
  assert.deepEqual(assessEligibility(input), {
    allowed: false, blockers: [{ code: 'INVALID_APPLICABILITY', subject: 'build' }],
  });
});

test('a pass cannot replace the policy not-applicable verdict', () => {
  const input = ready();
  input.gates[0].applicability = 'not_applicable';
  input.gates[0].reason = 'no build';
  assert.deepEqual(assessEligibility(input), {
    allowed: false, blockers: [{ code: 'INVALID_APPLICABILITY', subject: 'test' }],
  });
});

test('an empty gate list cannot authorize completion', () => {
  const input = ready();
  input.gates = [];
  assert.deepEqual(assessEligibility(input), {
    allowed: false, blockers: [{ code: 'MISSING_GATES', subject: 'gates' }],
  });
});

for (const freshness of ['stale', 'missing'] as const) {
  test(`a ${freshness} not-applicable assessment cannot authorize completion`, () => {
    const input = ready();
    input.gates[0] = {
      id: 'build', applicability: 'not_applicable', verdict: 'n/a', freshness, reason: 'documentation only',
    };
    assert.deepEqual(assessEligibility(input), {
      allowed: false, blockers: [{ code: 'EVIDENCE_NOT_CURRENT', subject: 'build' }],
    });
  });
}

test('all blockers are returned without changing the supplied facts', () => {
  const input = ready();
  input.tasks[0].status = 'blocked';
  input.gates[0].verdict = 'fail';
  const before = structuredClone(input);
  assert.deepEqual(assessEligibility(input), {
    allowed: false,
    blockers: [
      { code: 'TASKS_INCOMPLETE', subject: 'b01' },
      { code: 'GATE_FAILED', subject: 'test' },
    ],
  });
  assert.deepEqual(input, before);
});

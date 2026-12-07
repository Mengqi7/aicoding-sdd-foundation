export interface EligibilityInput {
  tasks: Array<{ id: string; status: 'todo' | 'doing' | 'done' | 'blocked' }>;
  gates: Array<{
    id: string;
    applicability: 'required' | 'not_applicable';
    verdict: 'pass' | 'fail' | 'skipped' | 'n/a';
    freshness: 'current' | 'stale' | 'missing';
    reason: string;
  }>;
}

export type EligibilityCode =
  | 'EMPTY_TASKS'
  | 'MISSING_GATES'
  | 'TASKS_INCOMPLETE'
  | 'GATE_FAILED'
  | 'GATE_SKIPPED'
  | 'EVIDENCE_NOT_CURRENT'
  | 'INVALID_APPLICABILITY';

export interface EligibilityDecision {
  allowed: boolean;
  blockers: Array<{ code: EligibilityCode; subject: string }>;
}

export function assessEligibility(input: EligibilityInput): EligibilityDecision {
  const blockers: EligibilityDecision['blockers'] = [];
  if (input.tasks.length === 0) {
    blockers.push({ code: 'EMPTY_TASKS', subject: 'tasks' });
  }
  for (const task of input.tasks) {
    if (task.status !== 'done') {
      blockers.push({ code: 'TASKS_INCOMPLETE', subject: task.id });
    }
  }
  if (input.gates.length === 0) {
    blockers.push({ code: 'MISSING_GATES', subject: 'gates' });
  }
  for (const gate of input.gates) {
    if (gate.applicability === 'not_applicable') {
      if (gate.verdict !== 'n/a' || gate.reason.trim() === '') {
        blockers.push({ code: 'INVALID_APPLICABILITY', subject: gate.id });
      } else if (gate.freshness !== 'current') {
        blockers.push({ code: 'EVIDENCE_NOT_CURRENT', subject: gate.id });
      }
      continue;
    }
    if (gate.verdict === 'n/a') {
      blockers.push({ code: 'INVALID_APPLICABILITY', subject: gate.id });
    } else if (gate.freshness !== 'current') {
      blockers.push({ code: 'EVIDENCE_NOT_CURRENT', subject: gate.id });
    } else if (gate.verdict === 'fail') {
      blockers.push({ code: 'GATE_FAILED', subject: gate.id });
    } else if (gate.verdict === 'skipped') {
      blockers.push({ code: 'GATE_SKIPPED', subject: gate.id });
    }
  }
  return { allowed: blockers.length === 0, blockers };
}

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createInitialChangeState } from '../src/core/schema.ts';
import { createInitialDigest, updateDigestContent } from '../src/core/digest.ts';
import {
  initWorkspace,
  startOrSwitchChange,
  readChangeState,
  writeChangeState,
  getDigestPath,
} from '../src/core/workspace.ts';

describe('P1-T02: workspace & context-digest engine', () => {
  it('renders GENERATED header and appends Decisions/Dead-ends/Handoff without losing existing notes', () => {
    const state = createInitialChangeState('feat-export', 'User Export', 'standard');
    const initial = createInitialDigest(state);
    assert.match(initial, /Track\*\*: standard/);
    assert.match(initial, /## 2\. Dead-ends/);

    const step1 = updateDigestContent(initial, state, {
      decision: '[D1] Use streaming WorkbookWriter',
      deadEnd: '[X1] Do not load full table in memory (OOM over 50k rows)',
    });
    assert.match(step1, /\[D1\] Use streaming WorkbookWriter/);
    assert.match(step1, /\[X1\] Do not load full table in memory/);
    assert.doesNotMatch(step1.split('## 3.')[0], /- \(暂无记录\)/);

    // Mutate state and add another dead-end; verify previous D1 and X1 remain intact
    state.stage = 'implement';
    state.activeTaskId = 'T01';
    state.tasks.push({
      id: 'T01',
      phase: 1,
      title: 'Export DTO',
      file: 'tasks/T01.md',
      dependsOn: [],
      writeScope: ['src/dto.ts'],
      verifyCmd: 'npm test',
      status: 'doing',
      subSteps: { code: 'doing', test: 'todo', review: 'todo' },
    });

    const step2 = updateDigestContent(step1, state, {
      deadEnd: '[X2] Avoid synchronous fs.writeFileSync in request loop',
      handoff: 'T01 code in progress',
    });

    assert.match(step2, /implement \(Task T01\/1: Export DTO \[code\]\)/);
    assert.match(step2, /\[D1\] Use streaming WorkbookWriter/);
    assert.match(step2, /\[X1\] Do not load full table in memory/);
    assert.match(step2, /\[X2\] Avoid synchronous fs\.writeFileSync/);
    assert.match(step2, /T01 code in progress/);
  });

  it('initializes workspace idempotently, preserves user AGENTS.md, and switches activeChangeId', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-ws-'));
    try {
      writeFileSync(join(root, 'AGENTS.md'), '# Existing User Rules\nKeep this line.\n', 'utf8');
      const res1 = initWorkspace(root, { projectName: 'demo-app', hosts: ['codex'] });
      assert.equal(res1.createdNew, true);
      assert.equal(res1.config.projectName, 'demo-app');

      const agentsMd = readFileSync(join(root, 'AGENTS.md'), 'utf8');
      assert.match(agentsMd, /# Existing User Rules\nKeep this line\./);
      assert.match(agentsMd, /<!-- SDD-FOUNDATION-START -->/);

      // Start two changes and switch between them
      const c1 = startOrSwitchChange(root, { title: 'Feature One', changeId: 'feat-1' });
      assert.equal(c1.changeId, 'feat-1');

      const c2 = startOrSwitchChange(root, { title: 'Feature Two', changeId: 'feat-2', track: 'fast' });
      assert.equal(c2.changeId, 'feat-2');
      assert.equal(readChangeState(root).changeId, 'feat-2');

      const switched = startOrSwitchChange(root, { switchTo: 'feat-1' });
      assert.equal(switched.changeId, 'feat-1');
      assert.equal(readChangeState(root).changeId, 'feat-1');

      // Append a note via writeChangeState
      writeChangeState(root, switched, { deadEnd: 'Never mutate global state' });
      const digest = readFileSync(getDigestPath(root, 'feat-1'), 'utf8');
      assert.match(digest, /Never mutate global state/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initWorkspace, startOrSwitchChange, getChangeDir, readChangeState } from '../src/core/workspace.ts';
import { computeActionPacket, advanceWorkflow } from '../src/core/navigator.ts';

describe('P1-T03: navigator & workflow state machine', () => {
  it('supports Fast Track auto-card synthesis (Rule 6.1) and full micro-loop to archived', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-nav-fast-'));
    try {
      initWorkspace(root, { projectName: 'fast-app' });
      const s0 = startOrSwitchChange(root, {
        title: 'Fix typo in button',
        changeId: 'fix-typo',
        track: 'fast',
      });
      assert.equal(s0.stage, 'explore_clarify');

      // 1. Draft finished -> waiting_human_approval (exitCode 2)
      const adv1 = advanceWorkflow(root);
      assert.equal(adv1.exitCode, 2);
      assert.equal(adv1.approvalStatus, 'waiting_human_approval');
      assert.ok(adv1.packet.humanCheckpointPrompt);

      // 2. Human approves -> Fast Track skips design & decompose, auto-creates T01, enters implement
      const adv2 = advanceWorkflow(root, { approve: true });
      assert.equal(adv2.exitCode, 0);
      assert.equal(adv2.toStage, 'implement');
      assert.equal(adv2.activeTaskId, 'T01');
      assert.equal(adv2.packet.activeTask?.currentSubStep, 'code');
      assert.deepEqual(adv2.packet.activeSkillPaths, ['skills/sdd-implement/SKILL.md']);

      // Audit fix verification: Fast Track skips design, so requiredContextFiles must point to 01-explore-and-req.md, NOT 02-design.md!
      assert.equal(
        adv2.packet.requiredContextFiles.some((f) => f.endsWith('01-explore-and-req.md')),
        true
      );
      assert.equal(
        adv2.packet.requiredContextFiles.some((f) => f.endsWith('02-design.md')),
        false
      );
      // 3. Advance through micro-loop: code -> test -> review -> verify
      const stepCode = advanceWorkflow(root);
      assert.equal(stepCode.packet.activeTask?.currentSubStep, 'test');
      assert.deepEqual(stepCode.packet.activeSkillPaths, ['skills/sdd-test/SKILL.md']);

      const stepTest = advanceWorkflow(root);
      assert.equal(stepTest.packet.activeTask?.currentSubStep, 'review');
      assert.deepEqual(stepTest.packet.activeSkillPaths, ['skills/sdd-code-review/SKILL.md']);

      const stepReview = advanceWorkflow(root);
      assert.equal(stepReview.toStage, 'verify');

      // 4. Verify -> waiting_human_approval -> approve -> archive -> archived
      const verWait = advanceWorkflow(root);
      assert.equal(verWait.exitCode, 2);
      const verApprove = advanceWorkflow(root, { approve: true });
      assert.equal(verApprove.toStage, 'archive');
      const archived = advanceWorkflow(root);
      assert.equal(archived.toStage, 'archived');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('supports Standard Track, dual-mode Skill resolution (Rule 6.4), multi-card loop, and --back-to rollback', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-nav-std-'));
    try {
      initWorkspace(root, { projectName: 'std-app', hosts: ['claude'] });
      // Remove installed .agents/skills/sdd-clarify to test 3-tier fallback to ~/.agents/skills/sdd-clarify/SKILL.md
      rmSync(join(root, '.agents', 'skills', 'sdd-clarify'), { recursive: true, force: true });

      const s0 = startOrSwitchChange(root, {
        title: 'User Export Feature',
        changeId: 'feat-export',
        track: 'standard',
      });

      const p0 = computeActionPacket(root, s0);
      assert.equal(p0.activeSkillPaths[0], '.agents/skills/sdd-explore/SKILL.md');
      assert.equal(p0.activeSkillPaths[1], 'skills/sdd-clarify/SKILL.md');
      // Explore -> Design -> Decompose
      advanceWorkflow(root);
      const toDesign = advanceWorkflow(root, { approve: true });
      assert.equal(toDesign.toStage, 'design');

      advanceWorkflow(root);
      const toDecompose = advanceWorkflow(root, { approve: true });
      assert.equal(toDecompose.toStage, 'decompose');

      // Write two task cards T01 and T02 in tasks/
      const changeDir = getChangeDir(root, 'feat-export');
      writeFileSync(
        join(changeDir, 'tasks', 'T01-model.md'),
        `---
id: T01
phase: 1
title: Export Model
dependsOn: []
writeScope: [src/model.ts]
verifyCmd: npm test
---
# T01`
      );
      writeFileSync(
        join(changeDir, 'tasks', 'T02-api.md'),
        `---
id: T02
phase: 1
title: Export API
dependsOn: [T01]
writeScope: [src/api.ts]
verifyCmd: npm test
---
# T02`
      );

      advanceWorkflow(root);
      const toImpl = advanceWorkflow(root, { approve: true });
      assert.equal(toImpl.toStage, 'implement');
      assert.equal(toImpl.activeTaskId, 'T01');

      // Complete T01 (code -> test -> review)
      advanceWorkflow(root);
      advanceWorkflow(root);
      const afterT01 = advanceWorkflow(root);
      assert.equal(afterT01.activeTaskId, 'T02');

      // Mid-flight re-plan: discover design flaw during T02, rollback to design (--back-to)
      const rolledBack = advanceWorkflow(root, {
        backTo: 'design',
        reason: 'Need pagination token in API contract',
      });
      assert.equal(rolledBack.toStage, 'design');
      assert.equal(rolledBack.approvalStatus, 'working');

      // Re-approve design -> decompose -> implement; verify T01 stays 'done' and activeTaskId resumes at T02!
      advanceWorkflow(root);
      advanceWorkflow(root, { approve: true }); // design -> decompose
      advanceWorkflow(root);
      const resumedImpl = advanceWorkflow(root, { approve: true }); // decompose -> implement
      assert.equal(resumedImpl.toStage, 'implement');
      assert.equal(resumedImpl.activeTaskId, 'T02');
      const latestState = readChangeState(root, 'feat-export');
      assert.equal(latestState.tasks.find((t) => t.id === 'T01')?.status, 'done');
      assert.equal(latestState.tasks.find((t) => t.id === 'T02')?.status, 'doing');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

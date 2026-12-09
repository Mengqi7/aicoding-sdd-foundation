import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initWorkspace, startOrSwitchChange, getChangeDir } from '../src/core/workspace.ts';
import { advanceWorkflow } from '../src/core/navigator.ts';
import { runSoftCheck } from '../src/core/checker.ts';

describe('Phase 4 (P4-T01 ~ P4-T02): Multi-Host Adapter, Epic Phase Rolling & RTM Coverage Radar', () => {
  it('installs all 11 built-in skills into .agents/skills/ and creates non-intrusive adapters for claude, codex, cursor, copilot', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-p4-adapter-'));
    try {
      writeFileSync(join(root, 'AGENTS.md'), '# Original User Rules\nDo not delete.\n', 'utf8');
      writeFileSync(join(root, 'CLAUDE.md'), '# Original Claude Notes\nKeep intact.\n', 'utf8');

      const res = initWorkspace(root, {
        projectName: 'consumer-app',
        hosts: ['claude', 'codex', 'cursor', 'copilot'],
      });

      // Verify all 11 skills were installed into .agents/skills/
      assert.equal(res.hostAdapt.installedSkills.length, 11);
      assert.equal(
        existsSync(join(root, '.agents', 'skills', 'sdd-task-decompose', 'SKILL.md')),
        true
      );
      assert.equal(
        existsSync(join(root, '.agents', 'skills', 'sdd-sandbox-verify', 'SKILL.md')),
        true
      );

      // Verify user rules in AGENTS.md and CLAUDE.md were preserved verbatim
      const agentsContent = readFileSync(join(root, 'AGENTS.md'), 'utf8');
      assert.match(agentsContent, /# Original User Rules\nDo not delete\./);
      assert.match(agentsContent, /<!-- SDD-FOUNDATION-START -->/);

      const claudeContent = readFileSync(join(root, 'CLAUDE.md'), 'utf8');
      assert.match(claudeContent, /# Original Claude Notes\nKeep intact\./);
      assert.match(claudeContent, /<!-- SDD-FOUNDATION-START -->/);

      // Verify Claude slash commands, Cursor rule, and Copilot instructions exist
      assert.equal(existsSync(join(root, '.claude', 'commands', 'sdd-start.md')), true);
      assert.equal(existsSync(join(root, '.claude', 'commands', 'sdd-next.md')), true);
      assert.equal(existsSync(join(root, '.cursor', 'rules', 'sdd.mdc')), true);
      assert.equal(existsSync(join(root, '.github', 'copilot-instructions.md')), true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('catches uncovered orphan requirements (UNCOVERED_REQUIREMENT) in sdd check during decompose', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-p4-rtm-'));
    try {
      initWorkspace(root);
      startOrSwitchChange(root, {
        title: 'RTM Coverage Check',
        changeId: 'feat-rtm',
        track: 'standard',
      });

      const changeDir = getChangeDir(root, 'feat-rtm');
      // Define REQ-01, REQ-02, REQ-03 in 01-explore-and-req.md
      writeFileSync(
        join(changeDir, '01-explore-and-req.md'),
        `# 01. Explore & Req
## Part 1: Exploration
Real exploration done.
## Part 2: Clarified Requirements
- **[REQ-01]**: Normal flow
- **[REQ-02]**: Empty boundary
- **[REQ-03]**: Rate limit error
`,
        'utf8'
      );

      // Advance to decompose
      advanceWorkflow(root);
      advanceWorkflow(root, { approve: true }); // design
      advanceWorkflow(root);
      advanceWorkflow(root, { approve: true }); // decompose

      // Create T01 covering REQ-01 and REQ-02, forgetting REQ-03!
      writeFileSync(
        join(changeDir, 'tasks', 'T01-core.md'),
        `---
id: T01
phase: 1
title: Core Flow
dependsOn: []
writeScope: [src/core.ts]
verifyCmd: npm test
---
# Task T01
Covers Requirements: REQ-01, REQ-02`,
        'utf8'
      );

      const check1 = runSoftCheck(root);
      assert.equal(check1.exitCode, 2);
      const rtmIssue = check1.report.issues.find((i) => i.code === 'UNCOVERED_REQUIREMENT');
      assert.ok(rtmIssue, 'Should warn about uncovered REQ-03');
      assert.match(rtmIssue.message, /REQ-03/);

      // Now add REQ-03 to T01 and verify check passes with exitCode 0
      writeFileSync(
        join(changeDir, 'tasks', 'T01-core.md'),
        `---
id: T01
phase: 1
title: Core Flow
dependsOn: []
writeScope: [src/core.ts]
verifyCmd: npm test
---
# Task T01
Covers Requirements: REQ-01, REQ-02, REQ-03`,
        'utf8'
      );

      const check2 = runSoftCheck(root);
      assert.equal(check2.exitCode, 0);
      assert.equal(check2.report.ok, true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('supports Epic Track rolling phase progression (--next-phase from Phase 1 into Phase 2)', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-p4-epic-'));
    try {
      initWorkspace(root);
      startOrSwitchChange(root, {
        title: 'Epic Multi-Phase System',
        changeId: 'epic-sys',
        track: 'epic',
      });

      // Explore -> Design -> Decompose (Phase 1)
      advanceWorkflow(root);
      advanceWorkflow(root, { approve: true });
      advanceWorkflow(root);
      advanceWorkflow(root, { approve: true });

      const changeDir = getChangeDir(root, 'epic-sys');
      writeFileSync(
        join(changeDir, 'tasks', 'T01-phase1.md'),
        `---
id: T01
phase: 1
title: Phase 1 Base
dependsOn: []
writeScope: [src/base.ts]
verifyCmd: npm test
---
# T01`,
        'utf8'
      );

      advanceWorkflow(root);
      const p1Impl = advanceWorkflow(root, { approve: true });
      assert.equal(p1Impl.packet.activePhase, 1);
      assert.equal(p1Impl.activeTaskId, 'T01');

      // Complete Phase 1 task T01 (code -> test -> review)
      advanceWorkflow(root);
      advanceWorkflow(root);
      const afterP1 = advanceWorkflow(root);
      assert.equal(afterP1.toStage, 'verify');
      assert.equal(advanceWorkflow(root, { nextPhase: true }).exitCode, 2);
      advanceWorkflow(root);
      assert.equal(advanceWorkflow(root, { nextPhase: true }).exitCode, 2);
      advanceWorkflow(root, { approve: true });
      advanceWorkflow(root);

      // Roll into Phase 2 using --next-phase!
      const rollP2 = advanceWorkflow(root, {
        nextPhase: true,
        reason: 'Phase 1 foundation complete, decompose Phase 2 API & UI',
      });
      assert.equal(rollP2.exitCode, 0);
      assert.equal(rollP2.toStage, 'decompose');
      assert.equal(rollP2.packet.activePhase, 2);

      // Add Phase 2 task T02 and enter Phase 2 implement
      writeFileSync(
        join(changeDir, 'tasks', 'T02-phase2.md'),
        `---
id: T02
phase: 2
title: Phase 2 API
dependsOn: [T01]
writeScope: [src/api.ts]
verifyCmd: npm test
---
# T02`,
        'utf8'
      );

      advanceWorkflow(root);
      const p2Impl = advanceWorkflow(root, { approve: true });
      assert.equal(p2Impl.toStage, 'implement');
      assert.equal(p2Impl.packet.activePhase, 2);
      assert.equal(p2Impl.activeTaskId, 'T02');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('keeps future cards pending until the current phase is verified and archived', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-p4-future-'));
    try {
      startOrSwitchChange(root, { title: 'Phased app', changeId: 'phased' });
      advanceWorkflow(root, { skipTo: 'decompose' });
      const tasks = join(getChangeDir(root, 'phased'), 'tasks');
      for (const [id, phase, dependsOn] of [['T01', 1, '[]'], ['T02', 2, '[T01]']]) {
        writeFileSync(join(tasks, `${id}.md`),
          `---\nid: ${id}\nphase: ${phase}\ntitle: ${id}\ndependsOn: ${dependsOn}\nwriteScope: [src/${id}.ts]\nverifyCmd: npm test\n---\n`);
      }
      advanceWorkflow(root);
      const started = advanceWorkflow(root, { approve: true });
      assert.equal(started.packet.track, 'epic');
      advanceWorkflow(root);
      advanceWorkflow(root);
      const verified = advanceWorkflow(root);
      assert.equal(verified.toStage, 'verify');
      assert.equal(verified.activeTaskId, null);
      assert.deepEqual(verified.packet.taskProgress, {
        currentPhase: { done: 1, registered: 1 },
        allRegistered: { done: 1, registered: 2 },
      });
      advanceWorkflow(root);
      advanceWorkflow(root, { approve: true });
      const archived = advanceWorkflow(root);
      assert.match(archived.packet.instruction, /--next-phase/);
      assert.equal(advanceWorkflow(root, { nextPhase: true }).packet.activePhase, 2);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

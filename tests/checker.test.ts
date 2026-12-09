import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initWorkspace, startOrSwitchChange, getChangeDir } from '../src/core/workspace.ts';
import { advanceWorkflow } from '../src/core/navigator.ts';
import {
  isExemptSystemFile,
  matchesWriteScope,
  runSoftCheck,
} from '../src/core/checker.ts';

describe('P1-T04: soft checker & Git scope radar', () => {
  it('flags an untouched design template and accepts completed numbered sections in either language', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-chk-design-'));
    try {
      startOrSwitchChange(root, { title: 'Design', changeId: 'design' });
      advanceWorkflow(root);
      advanceWorkflow(root, { approve: true });
      assert.equal(runSoftCheck(root).exitCode, 2);
      const design = join(getChangeDir(root, 'design'), '02-design.md');
      for (const headings of [
        ['架构', '模块', '数据', '接口', '界面'],
        ['Architecture', 'Modules', 'Data', 'API', 'UI'],
      ]) {
        writeFileSync(design, headings.map((heading, i) =>
          `## ${i + 1}. ${heading}\n${['Use one server.', 'Add export module.', 'Store CSV bytes.', 'GET /export returns CSV.', 'N/A: API only.'][i]}\n`
        ).join('\n'), 'utf8');
        assert.equal(runSoftCheck(root).exitCode, 0);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('does not count a requirement mentioned only in the index or as a longer identifier', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-chk-rtm-'));
    try {
      startOrSwitchChange(root, { title: 'RTM', changeId: 'rtm' });
      advanceWorkflow(root, { skipTo: 'decompose' });
      const change = getChangeDir(root, 'rtm');
      writeFileSync(join(change, '01-explore-and-req.md'), '- **[REQ-01]**: Export\n');
      writeFileSync(join(change, '03-tasks.md'), '| REQ-01 | T01 |\n');
      writeFileSync(join(change, 'tasks', 'T01.md'),
        '---\nid: T01\nphase: 1\ntitle: Export\nwriteScope: [src/export.ts]\nverifyCmd: npm test\n---\nCovers: REQ-010\n');
      assert.equal(runSoftCheck(root).exitCode, 2);
      assert.ok(runSoftCheck(root).report.issues.some((issue) => issue.code === 'UNCOVERED_REQUIREMENT'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('allows an Epic requirement to be explicitly deferred only to a later phase', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-chk-epic-'));
    try {
      startOrSwitchChange(root, { title: 'Epic RTM', changeId: 'epic-rtm', track: 'epic' });
      advanceWorkflow(root, { skipTo: 'decompose' });
      const change = getChangeDir(root, 'epic-rtm');
      writeFileSync(join(change, '01-explore-and-req.md'), '- **[REQ-01]**: Export\n- **[REQ-02]**: Browsable export\n');
      writeFileSync(join(change, 'tasks', 'T01.md'),
        '---\nid: T01\nphase: 1\ntitle: Export\nwriteScope: [src/export.ts]\nverifyCmd: npm test\n---\nCovers: REQ-01\n');
      const index = join(change, '03-tasks.md');
      for (const [target, expected] of [['DEFERRED: Phase 1', 2], ['DEFERRED: Phase 2', 0]]) {
        writeFileSync(index, `## 1. Phases\n- Implement the export in Phase 1.\n## 2. RTM\n| REQ-01 | T01 | API test |\n| REQ-02 | ${target} | Browser test |\n`);
        assert.equal(runSoftCheck(root).exitCode, expected);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reports scope checking as unavailable outside Git', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-chk-no-git-'));
    try {
      startOrSwitchChange(root, { title: 'No Git', track: 'fast' });
      advanceWorkflow(root);
      advanceWorkflow(root, { approve: true });
      const check = runSoftCheck(root);
      assert.equal(check.exitCode, 2);
      assert.ok(check.report.issues.some((issue) => issue.code === 'GIT_SCOPE_UNAVAILABLE'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('validates canonical task card IDs (T<number>), natural numeric ordering, and cross-phase DAG boundaries', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-chk-card-id-'));
    try {
      startOrSwitchChange(root, { title: 'Card IDs', changeId: 'card-ids', track: 'epic' });
      advanceWorkflow(root, { skipTo: 'decompose' });
      const change = getChangeDir(root, 'card-ids');
      writeFileSync(join(change, '01-explore-and-req.md'), '- **[REQ-01]**: Core\n');
      writeFileSync(
        join(change, 'tasks', 'bad.md'),
        '---\nid: TASK-A\nphase: 1\ntitle: Invalid ID\nwriteScope: [src/a.ts]\nverifyCmd: npm test\n---\nCovers: REQ-01\n'
      );
      const badCheck = runSoftCheck(root);
      assert.equal(badCheck.exitCode, 2);
      assert.ok(badCheck.report.issues.some((i) => i.code === 'INVALID_FRONTMATTER'));
      rmSync(join(change, 'tasks', 'bad.md'));

      // Cross-phase backward dependency (phase 1 card depending on phase 2 card) must fail
      writeFileSync(
        join(change, 'tasks', 'T02.md'),
        '---\nid: T02\nphase: 2\ntitle: Phase 2 API\nwriteScope: [src/b.ts]\nverifyCmd: npm test\n---\nCovers: REQ-01\n'
      );
      writeFileSync(
        join(change, 'tasks', 'T10.md'),
        '---\nid: T10\nphase: 1\ntitle: Phase 1 Base\ndependsOn: [T02]\nwriteScope: [src/a.ts]\nverifyCmd: npm test\n---\nCovers: REQ-01\n'
      );
      const crossPhase = runSoftCheck(root);
      assert.equal(crossPhase.exitCode, 2);
      assert.ok(crossPhase.report.issues.some((i) => i.code === 'INVALID_FRONTMATTER'));

      // Fix T10 to phase 2 depending on T02 (also verifies T2 sorts before T10!)
      writeFileSync(
        join(change, 'tasks', 'T01.md'),
        '---\nid: T01\nphase: 1\ntitle: Phase 1 Base\nwriteScope: [src/base.ts]\nverifyCmd: npm test\n---\nCovers: REQ-01\n'
      );
      writeFileSync(
        join(change, 'tasks', 'T10.md'),
        '---\nid: T10\nphase: 2\ntitle: Phase 2 Followup\ndependsOn: [T02]\nwriteScope: [src/c.ts]\nverifyCmd: npm test\n---\nCovers: REQ-01\n'
      );
      const okCheck = runSoftCheck(root);
      assert.equal(okCheck.exitCode, 0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('exempts .sdd and host rule files and matches POSIX/Windows writeScope prefixes (Rules 6.2 & 6.3)', () => {
    assert.equal(isExemptSystemFile('.sdd/changes/feat/state.json'), true);
    assert.equal(isExemptSystemFile('AGENTS.md'), true);
    assert.equal(isExemptSystemFile('CLAUDE.md'), true);
    assert.equal(isExemptSystemFile('src/core/schema.ts'), false);

    assert.equal(matchesWriteScope('src\\services\\export.ts', 'src/services/'), true);
    assert.equal(matchesWriteScope('src/services/export.ts', 'src/services/**'), true);
    assert.equal(matchesWriteScope('src/other/hack.ts', 'src/services/'), false);
  });

  it('detects out-of-scope edits while exempting files from already completed task cards (Rule 6.2.2)', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-chk-'));
    try {
      initWorkspace(root);
      startOrSwitchChange(root, {
        title: 'Scope Radar Test',
        changeId: 'feat-scope',
        track: 'standard',
      });

      // Advance to decompose
      advanceWorkflow(root);
      advanceWorkflow(root, { approve: true }); // design
      advanceWorkflow(root);
      advanceWorkflow(root, { approve: true }); // decompose

      const changeDir = getChangeDir(root, 'feat-scope');
      writeFileSync(join(changeDir, '01-explore-and-req.md'), '- **[REQ-01]**: DTO\n- **[REQ-02]**: Service\n');
      writeFileSync(join(changeDir, '03-tasks.md'), '## 1. Plan\nImplement DTO, then service.\n## 2. RTM\n| REQ-01 | T01 |\n| REQ-02 | T02 |\n');
      writeFileSync(
        join(changeDir, 'tasks', 'T01-dto.md'),
        `---
id: T01
phase: 1
title: DTO
dependsOn: []
writeScope: [src/dto.ts]
verifyCmd: node -e "process.exit(0)"
---
# T01
Covers: REQ-01`
      );
      writeFileSync(
        join(changeDir, 'tasks', 'T02-service.md'),
        `---
id: T02
phase: 1
title: Service
dependsOn: [T01]
writeScope: [src/service.ts]
verifyCmd: node -e "process.exit(0)"
---
# T02
Covers: REQ-02`
      );

      // Run check in decompose -> syncs T01 & T02 into state.json with 0 issues
      const decompCheck = runSoftCheck(root);
      assert.equal(decompCheck.exitCode, 0);
      assert.equal(decompCheck.report.ok, true);

      // Enter implement (T01) and finish T01 so activeTaskId becomes T02
      advanceWorkflow(root);
      advanceWorkflow(root, { approve: true }); // implement T01
      advanceWorkflow(root); // T01 code -> test
      advanceWorkflow(root); // T01 test -> review
      advanceWorkflow(root); // T01 review -> done, activates T02

      // Now on T02: modifying src/dto.ts (from completed T01) and src/service.ts (active T02) is allowed!
      const cleanCheck = runSoftCheck(root, {
        mockModifiedFiles: ['src\\dto.ts', 'src/service.ts', '.sdd/config.json'],
      });
      assert.equal(cleanCheck.exitCode, 0);
      assert.equal(cleanCheck.report.outOfScopeFiles.length, 0);

      // Modifying src/unrelated/hack.ts triggers OUT_OF_SCOPE_EDIT warning (exitCode 2)
      const dirtyCheck = runSoftCheck(root, {
        mockModifiedFiles: ['src/dto.ts', 'src/service.ts', 'src\\unrelated\\hack.ts'],
      });
      assert.equal(dirtyCheck.exitCode, 2);
      assert.deepEqual(dirtyCheck.report.outOfScopeFiles, ['src/unrelated/hack.ts']);
      assert.equal(dirtyCheck.report.issues[0].code, 'OUT_OF_SCOPE_EDIT');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

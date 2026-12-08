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

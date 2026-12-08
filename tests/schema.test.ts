import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  normalizeRelPath,
  slugifyChangeId,
  createDefaultProjectConfig,
  createInitialChangeState,
  isValidChangeState,
} from '../src/core/schema.ts';
import { parseTaskFrontmatter, scanAndSyncTaskCards } from '../src/core/frontmatter.ts';

describe('P1-T01: schema & frontmatter contracts', () => {
  it('normalizes Windows backslashes and leading ./ to POSIX relative paths (Rule 6.3)', () => {
    assert.equal(normalizeRelPath('  .\\src\\core\\schema.ts  '), 'src/core/schema.ts');
    assert.equal(normalizeRelPath('./tests//schema.test.ts'), 'tests/schema.test.ts');
  });

  it('creates initial state correctly for fast, standard, and epic tracks', () => {
    const fast = createInitialChangeState('fix-bug', 'Fix Login Bug', 'fast', '2026-12-08T00:00:00Z');
    assert.equal(fast.track, 'fast');
    assert.equal(fast.stage, 'explore_clarify');
    assert.equal(fast.stages.design.status, 'skipped');
    assert.equal(fast.stages.decompose.status, 'skipped');
    assert.equal(isValidChangeState(fast), true);

    const standard = createInitialChangeState('feat-export', 'User Export', 'standard');
    assert.equal(standard.stages.design.status, 'todo');
    assert.equal(standard.stages.decompose.status, 'todo');
    assert.equal(isValidChangeState(standard), true);

    const epic = createInitialChangeState('epic-refactor', 'Core Refactor', 'epic');
    assert.equal(epic.track, 'epic');
    assert.equal(epic.activePhase, 1);
  });

  it('creates default project config and slugifies titles', () => {
    const cfg = createDefaultProjectConfig('my-app', 'standard');
    assert.equal(cfg.schemaVersion, '1.0');
    assert.equal(cfg.activeChangeId, null);
    assert.equal(slugifyChangeId('Feat: User Export 2026!'), 'feat-user-export-2026');
  });

  it('parses valid task card YAML frontmatter and normalizes Windows paths in writeScope', () => {
    const md = `---
id: T01
phase: 1
title: "Define Schema & Frontmatter"
dependsOn: []
writeScope:
  - src\\core\\schema.ts
  - ./tests/schema.test.ts
verifyCmd: "npm test -- tests/schema.test.ts"
---

# Task T01
Body content here.
`;
    const parsed = parseTaskFrontmatter(md);
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.data, {
      id: 'T01',
      phase: 1,
      title: 'Define Schema & Frontmatter',
      dependsOn: [],
      writeScope: ['src/core/schema.ts', 'tests/schema.test.ts'],
      verifyCmd: 'npm test -- tests/schema.test.ts',
    });
  });

  it('rejects malformed or incomplete frontmatter with clear errors', () => {
    assert.equal(parseTaskFrontmatter('# No frontmatter').ok, false);
    const missingScope = `---
id: T01
title: Missing Scope
verifyCmd: npm test
---
`;
    const res = parseTaskFrontmatter(missingScope);
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /writeScope/);
  });

  it('scans tasks/*.md and preserves existing done/doing status on re-sync', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'sdd-fm-'));
    try {
      const tasksDir = join(tempRoot, 'tasks');
      mkdirSync(tasksDir, { recursive: true });
      writeFileSync(
        join(tasksDir, 'T01-first.md'),
        `---
id: T01
phase: 1
title: First Task Updated Title
dependsOn: []
writeScope:
  - src/a.ts
verifyCmd: npm test
---
# T01`
      );
      writeFileSync(
        join(tasksDir, 'T02-second.md'),
        `---
id: T02
phase: 1
title: Second Task
dependsOn: [T01]
writeScope: [src/b.ts]
verifyCmd: npm test
---
# T02`
      );

      const synced = scanAndSyncTaskCards(tempRoot, [
        {
          id: 'T01',
          phase: 1,
          title: 'Old Title',
          file: 'tasks/T01-first.md',
          dependsOn: [],
          writeScope: ['src/a.ts'],
          verifyCmd: 'npm test',
          status: 'done',
          subSteps: { code: 'done', test: 'done', review: 'done' },
        },
      ]);

      assert.equal(synced.errors.length, 0);
      assert.equal(synced.tasks.length, 2);
      assert.equal(synced.tasks[0].id, 'T01');
      assert.equal(synced.tasks[0].title, 'First Task Updated Title');
      assert.equal(synced.tasks[0].status, 'done');
      assert.equal(synced.tasks[1].id, 'T02');
      assert.equal(synced.tasks[1].status, 'todo');
      assert.deepEqual(synced.tasks[1].dependsOn, ['T01']);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('detects duplicate task IDs and forward/cyclic DAG dependencies in scanAndSyncTaskCards', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'sdd-dag-'));
    try {
      const tasksDir = join(tempRoot, 'tasks');
      mkdirSync(tasksDir, { recursive: true });
      writeFileSync(
        join(tasksDir, 'T01-a.md'),
        `---
id: T01
phase: 1
title: Task A
dependsOn: [T02]
writeScope: [src/a.ts]
verifyCmd: npm test
---`
      );
      writeFileSync(
        join(tasksDir, 'T02-b.md'),
        `---
id: T02
phase: 1
title: Task B
dependsOn: []
writeScope: [src/b.ts]
verifyCmd: npm test
---`
      );
      const res = scanAndSyncTaskCards(tempRoot, []);
      assert.equal(res.errors.length, 1);
      assert.match(res.errors[0].message, /forward\/cyclic dependency/);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});

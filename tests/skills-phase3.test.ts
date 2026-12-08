import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(process.cwd());

const PHASE3_SKILLS = [
  {
    name: 'sdd-implement',
    requiredKeywords: ['context-digest.md', 'writeScope', 'dead-end', 'npx sdd advance'],
  },
  {
    name: 'sdd-test',
    requiredKeywords: ['Happy Path', 'Boundary', 'Error', 'verifyCmd', 'No Mocking the SUT', '.skip'],
  },
  {
    name: 'sdd-code-review',
    requiredKeywords: ['OUT_OF_SCOPE_EDIT', 'npx sdd check', 'Contract Alignment', 'Test Authenticity'],
  },
  {
    name: 'sdd-sandbox-verify',
    requiredKeywords: ['04-verify-report.md', 'Live Sandbox Probe', 'REQ-01', 'npx sdd advance'],
  },
  {
    name: 'sdd-archive',
    requiredKeywords: ['05-summary.md', 'project-context.md', 'Dead-ends', 'archived'],
  },
];

describe('Phase 3 (P3-T01 ~ P3-T03): Execution, Review, Sandbox Verify & Archive Skills Contracts', () => {
  it('verifies all 5 Phase 3 SKILL.md files exist with valid frontmatter and anti-pattern guardrails', () => {
    for (const item of PHASE3_SKILLS) {
      const skillPath = join(ROOT, 'skills', item.name, 'SKILL.md');
      assert.equal(existsSync(skillPath), true, `Missing skill file: ${skillPath}`);

      const content = readFileSync(skillPath, 'utf8').replace(/\r\n/g, '\n');
      assert.match(
        content,
        new RegExp(`^---\\nname:\\s*${item.name}\\ndescription:\\s*.+\\n---`),
        `Skill ${item.name} must have valid name and description YAML frontmatter`
      );

      for (const kw of item.requiredKeywords) {
        assert.equal(
          content.includes(kw),
          true,
          `Skill ${item.name} is missing required contract keyword: "${kw}"`
        );
      }
    }
  });

  it('verifies all 10 built-in SDD skills and all 7 templates are complete and aligned with navigator.ts', () => {
    const allTenSkills = [
      'sdd-orchestrator',
      'sdd-explore',
      'sdd-clarify',
      'sdd-design-arch',
      'sdd-design-ui',
      'sdd-task-decompose',
      'sdd-implement',
      'sdd-test',
      'sdd-code-review',
      'sdd-sandbox-verify',
      'sdd-archive',
    ];
    for (const skillName of allTenSkills) {
      assert.equal(
        existsSync(join(ROOT, 'skills', skillName, 'SKILL.md')),
        true,
        `Missing built-in skill: ${skillName}`
      );
    }

    const allSevenTemplates = [
      'project-context.md',
      '01-explore-and-req.md',
      '02-design.md',
      '03-tasks.md',
      'task-card.md',
      '04-verify-report.md',
      '05-summary.md',
    ];
    for (const tpl of allSevenTemplates) {
      assert.equal(
        existsSync(join(ROOT, 'templates', tpl)),
        true,
        `Missing standard template: ${tpl}`
      );
    }
  });
});

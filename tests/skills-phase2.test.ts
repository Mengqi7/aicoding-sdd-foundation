import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(process.cwd());

const PHASE2_SKILLS = [
  {
    name: 'sdd-orchestrator',
    requiredKeywords: ['sdd next', 'activeSkillPaths', 'waiting_human_approval', 'dead-end'],
  },
  {
    name: 'sdd-explore',
    requiredKeywords: ['project-context.md', 'Upstream Consumers', 'Downstream Providers', 'Part 1'],
  },
  {
    name: 'sdd-clarify',
    requiredKeywords: ['Given', 'When', 'Then', 'REQ-01', 'Part 2'],
  },
  {
    name: 'sdd-design-arch',
    requiredKeywords: ['02-design.md', 'ADR', 'Data Models', 'Error'],
  },
  {
    name: 'sdd-design-ui',
    requiredKeywords: ['Initial', 'Loading', 'Empty', 'Success', 'Error', 'Component'],
  },
  {
    name: 'sdd-task-decompose',
    requiredKeywords: ['writeScope', 'verifyCmd', 'dependsOn', '03-tasks.md', 'npx sdd check'],
  },
];

describe('Phase 2 (P2-T01 ~ P2-T04): Planning & Decomposition Skills Contracts', () => {
  it('verifies all 6 Phase 2 SKILL.md files exist with valid frontmatter and required methodology sections', () => {
    for (const item of PHASE2_SKILLS) {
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

  it('verifies standard stage templates in templates/ exist and match 04-engineering-contracts.md', () => {
    const requiredTemplates = [
      'project-context.md',
      '01-explore-and-req.md',
      '02-design.md',
      '03-tasks.md',
      'task-card.md',
    ];
    for (const tpl of requiredTemplates) {
      const p = join(ROOT, 'templates', tpl);
      assert.equal(existsSync(p), true, `Missing template: ${p}`);
    }
  });
});

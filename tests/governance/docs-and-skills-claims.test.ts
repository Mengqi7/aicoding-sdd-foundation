import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getAllValidCommandNames, getAllValidFlagNames } from '../../src/cli/args.ts';
import { WORKFLOW_ACTIONS } from '../../src/adapters/hostAdapter.ts';
import {
  EMBEDDED_STAGE_PROTOCOLS,
  EMBEDDED_STAGE_SKILLS,
  EMBEDDED_TEMPLATES,
} from '../../src/generated/assets.ts';

const ROOT = resolve(process.cwd());

/**
 * 提取文本内反引号包裹的 CLI 调用片段（如 `` `sdd check --run-verify` `` 或 `` `npx sdd done` ``）中的子命令与长旗标。
 */
function extractSddCliClaims(markdown: string): Array<{
  rawSnippet: string;
  subcommand: string;
  flags: string[];
}> {
  const results: Array<{ rawSnippet: string; subcommand: string; flags: string[] }> = [];
  const inlineCodeRe = /`([^`\n]+)`/g;
  let m: RegExpExecArray | null;

  while ((m = inlineCodeRe.exec(markdown)) !== null) {
    const snippet = m[1].trim();
    // 匹配以 `sdd <cmd>`、`npx sdd <cmd>` 或 `node .sdd/bin/sdd.mjs <cmd>` 开头的命令示例（排除 `/sdd-propose` 斜杠指令与 `sdd-*` 文件名）
    const cmdMatch = snippet.match(
      /^(?:npx\s+sdd|node\s+(?:["'][^"']*\/)?sdd\.mjs|sdd)\s+([a-z][a-z0-9-]*)\b(.*)$/
    );
    if (!cmdMatch) continue;
    const subcommand = cmdMatch[1];
    const tail = cmdMatch[2] ?? '';

    // 跳过自然语言连接词（如 `sdd CLI`）
    if (subcommand === 'cli') continue;

    const flags: string[] = [];
    const flagRe = /(?:^|\s)--([a-z][a-z0-9-]*)\b/g;
    let fm: RegExpExecArray | null;
    while ((fm = flagRe.exec(tail)) !== null) {
      flags.push(fm[1]);
    }
    results.push({ rawSnippet: snippet, subcommand, flags });
  }

  return results;
}

describe('Governance Gate (CAP-007): Documentation, Skills & Embedded Assets Parity Claims', () => {
  it('verifies every sdd subcommand and --flag cited in skills/*, WORKFLOW_ACTIONS, and README.md actually exists in CLI registry', () => {
    const validCommands = getAllValidCommandNames();
    const validFlags = getAllValidFlagNames();

    const sourcesToAudit: Array<{ label: string; content: string }> = [
      { label: 'README.md', content: readFileSync(join(ROOT, 'README.md'), 'utf8') },
    ];

    for (const dir of readdirSync(join(ROOT, 'skills'), { withFileTypes: true })) {
      if (!dir.isDirectory()) continue;
      const p = join(ROOT, 'skills', dir.name, 'SKILL.md');
      sourcesToAudit.push({ label: `skills/${dir.name}/SKILL.md`, content: readFileSync(p, 'utf8') });
    }

    for (const action of WORKFLOW_ACTIONS) {
      sourcesToAudit.push({ label: `WORKFLOW_ACTIONS[${action.skillName}]`, content: action.body });
    }

    let auditedCount = 0;
    for (const src of sourcesToAudit) {
      const claims = extractSddCliClaims(src.content);
      for (const claim of claims) {
        auditedCount++;
        assert.equal(
          validCommands.has(claim.subcommand),
          true,
          `[${src.label}] references unregistered CLI subcommand "${claim.subcommand}" in \`${claim.rawSnippet}\``
        );
        for (const flag of claim.flags) {
          assert.equal(
            validFlags.has(flag),
            true,
            `[${src.label}] references unregistered CLI flag "--${flag}" in \`${claim.rawSnippet}\``
          );
        }
      }
    }

    assert.ok(auditedCount >= 25, `Expected to audit >=25 CLI snippets, got ${auditedCount}`);
  });

  it('verifies src/generated/assets.ts stays 100% synchronized with disk skills/ and templates/', () => {
    const diskSkillNames = readdirSync(join(ROOT, 'skills'), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();

    assert.deepEqual(Object.keys(EMBEDDED_STAGE_SKILLS).sort(), diskSkillNames);
    assert.deepEqual(Object.keys(EMBEDDED_STAGE_PROTOCOLS).sort(), diskSkillNames);

    for (const name of diskSkillNames) {
      const diskRaw = readFileSync(join(ROOT, 'skills', name, 'SKILL.md'), 'utf8').replace(
        /\r\n/g,
        '\n'
      );
      assert.equal(EMBEDDED_STAGE_SKILLS[name], diskRaw, `Stale embedded skill: ${name}`);
    }

    const diskTemplates = readdirSync(join(ROOT, 'templates'))
      .filter((f) => f.endsWith('.md'))
      .sort();
    assert.deepEqual(Object.keys(EMBEDDED_TEMPLATES).sort(), diskTemplates);
  });
});

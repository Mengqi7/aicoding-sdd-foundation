/**
 * @file src/core/workspace.ts
 * @description File system persistence for `.sdd/config.json`, `.sdd/project-context.md`,
 *              `.sdd/changes/<changeId>/state.json`, stage templates, and host guidance blocks.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, basename } from 'node:path';
import {
  createDefaultProjectConfig,
  createInitialChangeState,
  isValidChangeState,
  slugifyChangeId,
  type ChangeState,
  type HostType,
  type SddProjectConfig,
  type TrackType,
} from './schema.ts';
import {
  createInitialDigest,
  updateDigestContent,
  type NoteAppendInput,
} from './digest.ts';
import {
  installHostAdapters,
  SDD_MARKER_END,
  SDD_MARKER_START,
  type HostAdaptResult,
} from '../adapters/hostAdapter.ts';

export { SDD_MARKER_START, SDD_MARKER_END };

export function getSddRoot(projectRoot: string): string {
  return join(projectRoot, '.sdd');
}

export function getConfigPath(projectRoot: string): string {
  return join(projectRoot, '.sdd', 'config.json');
}

export function getProjectContextPath(projectRoot: string): string {
  return join(projectRoot, '.sdd', 'project-context.md');
}

export function getChangeDir(projectRoot: string, changeId: string): string {
  return join(projectRoot, '.sdd', 'changes', changeId);
}

export function getStatePath(projectRoot: string, changeId: string): string {
  return join(getChangeDir(projectRoot, changeId), 'state.json');
}

export function getDigestPath(projectRoot: string, changeId: string): string {
  return join(getChangeDir(projectRoot, changeId), 'context-digest.md');
}

/**
 * Default template for `.sdd/project-context.md` (Section 4.1 of 04-engineering-contracts.md).
 */
export function renderDefaultProjectContext(projectName: string): string {
  return `# Project Context & Engineering Conventions (${projectName})

## 1. Tech Stack & Runtime
- **Language / Runtime**: (e.g., TypeScript 5.x, Node.js >= 22)
- **Frameworks & Core Libraries**: (e.g., Express / Vue 3 / Pinia)
- **Test Runner**: \`npm test\`

## 2. Directory Layout & Module Boundaries
- \`src/core/\`: 核心领域与状态逻辑（纯函数优先）
- \`src/cli.ts\`: 命令行交互入口
- \`tests/\`: 单元与集成测试

## 3. Standard Verification Commands
- **Unit Test**: \`npm test\`
- **Typecheck / Lint**: \`npm run typecheck\`

## 4. Global Coding Redlines
- 遵循仓库既有命名、错误处理与模块化规范，严禁引入未经批准的外部重型依赖。
`;
}

export function renderExploreAndReqTemplate(title: string, track: TrackType): string {
  return `# 01. Explore & Requirements: ${title}

## Part 1: Codebase Exploration & Impact Analysis (由 \`sdd-explore\` 生成)
### 1.1 Existing Entrypoints & Call Chain (2-Hop)
- **Entrypoints**: (待探索填写)
- **Upstream Consumers (谁调用它)**: (待探索填写)
- **Downstream Providers (它依赖谁)**: (待探索填写)

### 1.2 Reusable Assets (严禁重复造轮子)
- (待探索填写)

### 1.3 Complexity Assessment & Recommended Track
- **Recommended Track**: \`${track}\`
- **Reason**: (待探索填写)

---

## Part 2: Clarified Requirements & Acceptance Criteria (由 \`sdd-clarify\` 生成)
### 2.1 Clarified Decisions (Q&A)
- **Q1**: ... → **Decision**: ...

### 2.2 Acceptance Scenarios (Given / When / Then)
- **[REQ-01] (Normal)**: Given ... When ... Then ...
- **[REQ-02] (Boundary / Error)**: Given ... When ... Then ...

### 2.3 Non-Goals & Forbidden Side Effects
- (明确本次不修改的边界)
`;
}

export function renderDesignTemplate(title: string): string {
  return `# 02. Technical Design: ${title}

## 1. Architecture & Approach (ADR)
- **Chosen Approach**: ...
- **Why / Tradeoffs**: ...

## 2. Module & File Change Plan
| File Path | Action (New/Modify/Delete) | Responsibility |
| :--- | :--- | :--- |
| ... | ... | ... |

## 3. Data Models & Schema Contracts
- ...

## 4. API / Interface Signatures & Error Codes
- ...

## 5. Frontend UI & Interaction State Matrix (若涉及前端，由 \`sdd-design-ui\` 填写；否则注明 N/A)
- **Component Tree**: N/A
- **5-State Matrix**: Initial / Loading / Empty / Success / Error
`;
}

export function renderTasksIndexTemplate(title: string): string {
  return `# 03. Task Decomposition & RTM: ${title}

## 1. Phase & Dependency Plan
- **Phase 1**: Core implementation & unit tests

## 2. Requirement Traceability Matrix (RTM)
| Requirement ID | Covered By Task ID(s) | Verification Method |
| :--- | :--- | :--- |
| REQ-01 | T01 | Unit test |
`;
}

export function renderTaskCardTemplate(
  id: string,
  title: string,
  writeScope: string[] = ['src/'],
  verifyCmd: string = 'npm test'
): string {
  const scopeLines = writeScope.map((s) => `  - ${s}`).join('\n');
  return `---
id: ${id}
phase: 1
title: ${title}
dependsOn: []
writeScope:
${scopeLines}
verifyCmd: ${verifyCmd}
---

# Task ${id}: ${title}

## 1. Goal & Requirement Mapping
- **Covers Requirements**: \`REQ-01\`
- **Target Outcome**: 完成 ${title} 并通过验证命令。

## 2. Context & Contract References
- **Read Scope**: \`.sdd/project-context.md\`, \`01-explore-and-req.md\`
- **Key Contract**: 严格遵循已确认的需求与接口边界。

## 3. Implementation Steps
1. 在允许的 \`writeScope\` 范围内实现目标功能。
2. 编写并通过对应的真实单元测试。

## 4. Verification & Test Cases
- **Command**: \`${verifyCmd}\`
- **Required Cases**:
  - [ ] Happy path
  - [ ] Boundary / Error case
`;
}

export function renderVerifyReportTemplate(title: string): string {
  return `# 04. Sandbox Verification Report: ${title}

## 1. Full Suite & Static Checks
- **Typecheck / Lint**: (记录真实命令与退出码)
- **Unit & Integration Tests**: (记录真实命令与通过用例数)

## 2. Live Sandbox Probe (本地真实环境探测)
- **Command / Probe Executed**: ...
- **Observed Output**: ...

## 3. Verification Conclusion
- **Status**: PASS / BLOCKED
`;
}

export function renderSummaryTemplate(title: string): string {
  return `# 05. Change Archive Summary: ${title}

## 1. Delivered Capabilities
- ...

## 2. Key Decisions & Dead-ends Promoted to Project Context
- ...
`;
}

/**
 * Initializes `.sdd/` in the target project root idempotently.
 */
export function initWorkspace(
  projectRoot: string,
  options: {
    projectName?: string;
    defaultTrack?: TrackType;
    hosts?: HostType[];
  } = {}
): { config: SddProjectConfig; createdNew: boolean; hostAdapt: HostAdaptResult } {
  const sddRoot = getSddRoot(projectRoot);
  const changesDir = join(sddRoot, 'changes');
  mkdirSync(changesDir, { recursive: true });

  const configPath = getConfigPath(projectRoot);
  const projectName = options.projectName?.trim() || basename(projectRoot) || 'project';
  let config: SddProjectConfig;
  let createdNew = false;

  if (existsSync(configPath)) {
    config = readProjectConfig(projectRoot);
    if (options.defaultTrack) config.defaultTrack = options.defaultTrack;
    if (options.hosts && options.hosts.length > 0) config.hosts = options.hosts;
    writeProjectConfig(projectRoot, config);
  } else {
    config = createDefaultProjectConfig(
      projectName,
      options.defaultTrack ?? 'standard',
      options.hosts ?? ['claude', 'codex']
    );
    writeProjectConfig(projectRoot, config);
    createdNew = true;
  }

  const projectContextPath = getProjectContextPath(projectRoot);
  if (!existsSync(projectContextPath)) {
    writeFileSync(projectContextPath, renderDefaultProjectContext(config.projectName), 'utf8');
  }

  const hostAdapt = installHostAdapters(projectRoot, config.hosts);

  return { config, createdNew, hostAdapt };
}

export function readProjectConfig(projectRoot: string): SddProjectConfig {
  const configPath = getConfigPath(projectRoot);
  if (!existsSync(configPath)) {
    throw new Error('SDD_NOT_INITIALIZED: Run "sdd init" first.');
  }
  const parsed = JSON.parse(readFileSync(configPath, 'utf8')) as SddProjectConfig;
  return parsed;
}

export function writeProjectConfig(projectRoot: string, config: SddProjectConfig): void {
  const configPath = getConfigPath(projectRoot);
  mkdirSync(getSddRoot(projectRoot), { recursive: true });
  writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', 'utf8');
}

export function resolveActiveChangeId(
  projectRoot: string,
  explicitChangeId?: string
): string {
  if (explicitChangeId?.trim()) {
    return explicitChangeId.trim();
  }
  const config = readProjectConfig(projectRoot);
  if (!config.activeChangeId) {
    throw new Error('NO_ACTIVE_CHANGE: Run "sdd start <title>" to start a change.');
  }
  return config.activeChangeId;
}

/**
 * Starts a new change or switches to an existing change (`--switch`).
 */
export function startOrSwitchChange(
  projectRoot: string,
  options: {
    title?: string;
    changeId?: string;
    track?: TrackType;
    switchTo?: string;
    nowIso?: string;
  }
): ChangeState {
  if (!existsSync(getConfigPath(projectRoot))) {
    initWorkspace(projectRoot);
  }
  const config = readProjectConfig(projectRoot);

  if (options.switchTo?.trim()) {
    const targetId = options.switchTo.trim();
    const state = readChangeState(projectRoot, targetId);
    config.activeChangeId = targetId;
    writeProjectConfig(projectRoot, config);
    return state;
  }

  const title = options.title?.trim();
  if (!title && !options.changeId?.trim()) {
    throw new Error('MISSING_TITLE: Please provide a change title or --id.');
  }

  const changeId = options.changeId?.trim() || slugifyChangeId(title!);
  const track = options.track ?? config.defaultTrack ?? 'standard';
  const changeDir = getChangeDir(projectRoot, changeId);
  const statePath = getStatePath(projectRoot, changeId);

  if (existsSync(statePath)) {
    config.activeChangeId = changeId;
    writeProjectConfig(projectRoot, config);
    return readChangeState(projectRoot, changeId);
  }

  mkdirSync(join(changeDir, 'tasks'), { recursive: true });
  const state = createInitialChangeState(changeId, title ?? changeId, track, options.nowIso);

  // Create initial stage artifact skeleton for Stage 1
  const stage1Path = join(changeDir, '01-explore-and-req.md');
  if (!existsSync(stage1Path)) {
    writeFileSync(stage1Path, renderExploreAndReqTemplate(state.title, track), 'utf8');
  }

  writeChangeState(projectRoot, state);
  const digestPath = getDigestPath(projectRoot, changeId);
  writeFileSync(digestPath, createInitialDigest(state), 'utf8');

  config.activeChangeId = changeId;
  writeProjectConfig(projectRoot, config);
  return state;
}

export function readChangeState(projectRoot: string, changeId?: string): ChangeState {
  const resolvedId = resolveActiveChangeId(projectRoot, changeId);
  const statePath = getStatePath(projectRoot, resolvedId);
  if (!existsSync(statePath)) {
    throw new Error(`CHANGE_NOT_FOUND: Change "${resolvedId}" does not exist.`);
  }
  const raw = JSON.parse(readFileSync(statePath, 'utf8'));
  if (!isValidChangeState(raw)) {
    throw new Error(`INVALID_STATE_SCHEMA: Corrupted state.json for "${resolvedId}".`);
  }
  return raw;
}

export function writeChangeState(
  projectRoot: string,
  state: ChangeState,
  notes?: NoteAppendInput
): void {
  const changeDir = getChangeDir(projectRoot, state.changeId);
  mkdirSync(join(changeDir, 'tasks'), { recursive: true });
  state.updatedAt = new Date().toISOString();
  const statePath = getStatePath(projectRoot, state.changeId);
  writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n', 'utf8');

  // Always keep context-digest.md GENERATED block in sync
  const digestPath = getDigestPath(projectRoot, state.changeId);
  const existingDigest = existsSync(digestPath) ? readFileSync(digestPath, 'utf8') : '';
  const updatedDigest = updateDigestContent(existingDigest, state, notes);
  writeFileSync(digestPath, updatedDigest, 'utf8');
}

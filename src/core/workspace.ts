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
  type ArtifactLanguage,
  type ChangeState,
  type HostType,
  type SddProjectConfig,
  type TrackType,
} from './schema.ts';
import {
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
export function renderDefaultProjectContext(projectName: string, language: ArtifactLanguage = 'en'): string {
  if (language === 'zh-CN') return `# 项目画像与工程约定（${projectName}）

## 1. 技术栈与运行环境
- 记录语言、框架、运行时与测试工具。

## 2. 目录与模块边界
- 记录实测的核心目录、职责及复用点。

## 3. 验证命令
- 记录实际存在的测试、类型检查及构建命令。

## 4. 编码红线
- 记录项目特有的工程约定与禁忌。
`;
  return `# Project Context & Engineering Conventions (${projectName})

## 1. Tech Stack & Runtime
- **Language / Runtime**: (e.g., TypeScript 5.x, Node.js >= 22)
- **Frameworks & Core Libraries**: (e.g., Express / Vue 3 / Pinia)
- **Test Runner**: \`npm test\`

## 2. Directory Layout & Module Boundaries
- Record actual source entrypoints, module boundaries and reusable code.

## 3. Standard Verification Commands
- **Unit Test**: \`npm test\`
- **Typecheck / Lint**: \`npm run typecheck\`

## 4. Global Coding Redlines
- Record project-specific conventions and constraints.
`;
}

export function renderExploreAndReqTemplate(title: string, track: TrackType, language: ArtifactLanguage = 'en'): string {
  if (language === 'zh-CN') return `# 01. 探索与需求: ${title}

## 第 1 部分：存量探索与影响面
### 1.1 入口与上下游调用链
- 入口、调用方、依赖：...

### 1.2 可复用资产
- ...

### 1.3 复杂度与推荐轨道
- 推荐轨道：\`${track}\`
- 理由：...

## 第 2 部分：需求澄清与验收标准
### 2.1 澄清决策
- 待确认事项／已确认决定及依据：...

### 2.2 验收场景
- **[REQ-01]**：给定 ...，当 ...，则 ...

### 2.3 非目标与禁止副作用
- ...
`;
  return `# 01. Explore & Requirements: ${title}

## Part 1: Codebase Exploration & Impact Analysis
### 1.1 Existing Entrypoints & Call Chain (2-Hop)
- **Entrypoints**: ...
- **Upstream Consumers**: ...
- **Downstream Providers**: ...

### 1.2 Reusable Assets
- ...

### 1.3 Complexity Assessment & Recommended Track
- **Recommended Track**: \`${track}\`
- **Reason**: ...

---

## Part 2: Clarified Requirements & Acceptance Criteria
### 2.1 Clarified Decisions (Q&A)
- Pending decisions / confirmed decisions with evidence: ...

### 2.2 Acceptance Scenarios (Given / When / Then)
- **[REQ-01] (Normal)**: Given ... When ... Then ...
- **[REQ-02] (Boundary / Error)**: Given ... When ... Then ...

### 2.3 Non-Goals & Forbidden Side Effects
- ...
`;
}

export function renderDesignTemplate(title: string, language: ArtifactLanguage = 'en'): string {
  if (language === 'zh-CN') return `# 02. 技术设计: ${title}

## 1. 架构选型与取舍
- ...

## 2. 模块与文件变更计划
| 文件路径 | 变更类型 | 职责 |
| --- | --- | --- |
| ... | ... | ... |

## 3. 数据模型与约束
- ...

## 4. 接口契约与错误码
- ...

## 5. 界面与交互设计
- 组件树、交互状态、接口绑定及原型；不涉及界面时说明原因：...
`;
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

## 5. Frontend UI & Interaction State Matrix
- Component tree, interaction states, API bindings and prototype; explain if not applicable: ...
`;
}

export function renderTasksIndexTemplate(title: string, language: ArtifactLanguage = 'en'): string {
  if (language === 'zh-CN') return `# 03. 任务拆解与追溯矩阵: ${title}

## 1. 分期与依赖计划
- 当前期、后续期与各期验收边界：...

## 2. 需求追溯矩阵
| 需求编号 | 直接验收卡片 | 验证方法 |
| --- | --- | --- |
| ... | ... | ... |
`;
  return `# 03. Task Decomposition & RTM: ${title}

## 1. Phase & Dependency Plan
- Current phase, later phases and acceptance boundaries: ...

## 2. Requirement Traceability Matrix (RTM)
| Requirement ID | Covered By Task ID(s) | Verification Method |
| :--- | :--- | :--- |
| ... | ... | ... |
`;
}

export function renderTaskCardTemplate(
  id: string,
  title: string,
  writeScope: string[] = ['src/'],
  verifyCmd: string = 'npm test',
  language: ArtifactLanguage = 'en'
): string {
  const scopeLines = writeScope.map((s) => `  - ${s}`).join('\n');
  const frontmatter = `---
id: ${id}
phase: 1
title: ${title}
dependsOn: []
writeScope:
${scopeLines}
verifyCmd: ${verifyCmd}
---
`;

  if (language === 'zh-CN') return `${frontmatter}
# 任务 ${id}: ${title}

## 1. 目标与需求映射
- 需求编号与交付结果：...

## 2. 读取范围与契约引用
- 文件及章节：...

## 3. 实施步骤
- ...

## 4. 验收条件与用例
- 验证命令：\`${verifyCmd}\`
- 正常、边界及异常路径：...
`;

  return `${frontmatter}
# Task ${id}: ${title}

## 1. Goal & Requirement Mapping
- Requirements and target outcome: ...

## 2. Context & Contract References
- Files and contract sections: ...

## 3. Implementation Steps
- ...

## 4. Verification & Test Cases
- **Command**: \`${verifyCmd}\`
- **Required Cases**:
  - [ ] Happy path
  - [ ] Boundary / Error case
`;
}

export function renderVerifyReportTemplate(title: string, language: ArtifactLanguage = 'en'): string {
  if (language === 'zh-CN') return `# 04. 本地验收报告: ${title}

## 1. 验收范围与回归检查
- 当前期、验收边界、实际命令和结果：...

## 2. 真实运行探测
- 启动命令、实际探测、观察结果、清理：...

## 3. 验收结论
- 本期结论和证据：...
- 整体交付状态与后续项：...
`;
  return `# 04. Sandbox Verification Report: ${title}

## 1. Full Suite & Static Checks
- Scope, actual commands, exit codes and test counts: ...

## 2. Live Sandbox Probe
- **Command / Probe Executed**: ...
- **Observed Output**: ...

## 3. Verification Conclusion
- Phase result and evidence: ...
- Overall delivery status and remaining work: ...
`;
}

export function renderSummaryTemplate(title: string, language: ArtifactLanguage = 'en'): string {
  if (language === 'zh-CN') return `# 05. 归档总结: ${title}

## 1. 已交付能力与边界
- ...

## 2. 已沉淀的决策与死路
- ...
`;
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
    artifactLanguage?: ArtifactLanguage;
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
    if (options.artifactLanguage) config.artifactLanguage = options.artifactLanguage;
    writeProjectConfig(projectRoot, config);
  } else {
    config = createDefaultProjectConfig(
      projectName,
      options.defaultTrack ?? 'standard',
      options.hosts ?? []
    );
    config.artifactLanguage = options.artifactLanguage ?? 'zh-CN';
    writeProjectConfig(projectRoot, config);
    createdNew = true;
  }

  const projectContextPath = getProjectContextPath(projectRoot);
  if (!existsSync(projectContextPath)) {
    writeFileSync(projectContextPath, renderDefaultProjectContext(config.projectName, config.artifactLanguage), 'utf8');
  }

  const hostAdapt = installHostAdapters(projectRoot, options.hosts ?? []);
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

export function getArtifactLanguage(projectRoot: string): ArtifactLanguage {
  return readProjectConfig(projectRoot).artifactLanguage === 'zh-CN' ? 'zh-CN' : 'en';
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
    writeFileSync(stage1Path, renderExploreAndReqTemplate(state.title, track, config.artifactLanguage), 'utf8');
  }

  writeChangeState(projectRoot, state);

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
  const updatedDigest = updateDigestContent(existingDigest, state, notes, getArtifactLanguage(projectRoot));
  writeFileSync(digestPath, updatedDigest, 'utf8');
}

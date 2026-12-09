/**
 * @file src/core/workspace.ts
 * @description `.sdd/` 工作区文件持久化引擎：负责管理 `config.json`、`project-context.md`、
 *              `changes/<changeId>/state.json`、中英文阶段产物模板及原子化落盘。
 *
 * 工程保障：
 * 1. 路径防穿越：所有 `changeId` 读写入口均经过 `assertValidChangeId` 强校验。
 * 2. 原子化写盘：`state.json` 与 `config.json` 采用“临时文件 + `renameSync`”原子替换，杜绝进程中断写出空文件。
 * 3. 语言幂等：新工作区默认中文产物（`zh-CN`），未声明语言的历史配置兼容回退英文（`en`），且绝不重写既有 Markdown。
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import {
  assertValidChangeId,
  createDefaultProjectConfig,
  createInitialChangeState,
  isValidChangeState,
  SddCliError,
  slugifyChangeId,
  type ArtifactLanguage,
  type ChangeState,
  type DeliveryMode,
  type HostType,
  type ProfileType,
  type SddProjectConfig,
  type TrackType,
} from './schema.ts';
import { forgetKnownProject, rememberKnownProject } from './runtimeHome.ts';
import { writeTextFileAtomic } from './fileView.ts';
import {
  ensureSddGitignore,
  resolveActiveChangeId as resolveSessionActiveChangeId,
  writeLocalSessionActiveChange,
} from './rootResolver.ts';
import { updateDigestContent, type NoteAppendInput } from './digest.ts';
import {
  installHostAdapters,
  SDD_MARKER_END,
  SDD_MARKER_START,
  type HostAdaptOptions,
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

/** 获取指定变更目录路径（内置路径穿越拦截） */
export function getChangeDir(projectRoot: string, changeId: string): string {
  const validId = assertValidChangeId(changeId);
  return join(projectRoot, '.sdd', 'changes', validId);
}

export function getStatePath(projectRoot: string, changeId: string): string {
  return join(getChangeDir(projectRoot, changeId), 'state.json');
}

export function getDigestPath(projectRoot: string, changeId: string): string {
  return join(getChangeDir(projectRoot, changeId), 'context-digest.md');
}

/**
 * `.sdd/project-context.md` 默认初始化模板（支持纯中文 / 纯英文）。
 */
export function renderDefaultProjectContext(
  projectName: string,
  language: ArtifactLanguage = 'en'
): string {
  if (language === 'zh-CN') {
    return `# 项目画像与工程约定（${projectName}）

## 1. 技术栈与运行环境
- 记录语言、框架、运行时与测试工具。

## 2. 目录与模块边界
- 记录实测的核心目录、职责及复用点。

## 3. 验证命令
- 记录实际存在的测试、类型检查及构建命令。

## 4. 编码红线
- 记录项目特有的工程约定与禁忌。
`;
  }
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

/** Stage 1（探索与需求澄清）初始模板 */
export function renderExploreAndReqTemplate(
  title: string,
  track: TrackType,
  language: ArtifactLanguage = 'en'
): string {
  if (language === 'zh-CN') {
    return `# 01. 探索与需求: ${title}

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
  }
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

/** Stage 2（技术设计）初始模板 */
export function renderDesignTemplate(
  title: string,
  language: ArtifactLanguage = 'en'
): string {
  if (language === 'zh-CN') {
    return `# 02. 技术设计: ${title}

## 1. 架构选型与全局红线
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
  }
  return `# 02. Technical Design: ${title}

## 1. Architecture & Global Invariants (ADR)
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

/** Stage 3（任务拆解与 RTM 总表）初始模板 */
export function renderTasksIndexTemplate(
  title: string,
  language: ArtifactLanguage = 'en'
): string {
  if (language === 'zh-CN') {
    return `# 03. 任务拆解与追溯矩阵: ${title}

## 1. 分期与依赖计划
- 当前期、后续期与各期验收边界：...

## 2. 需求追溯矩阵
| 需求编号 | 直接验收卡片 | 验证方法 |
| --- | --- | --- |
| ... | ... | ... |
`;
  }
  return `# 03. Task Decomposition & RTM: ${title}

## 1. Phase & Dependency Plan
- Current phase, later phases and acceptance boundaries: ...

## 2. Requirement Traceability Matrix (RTM)
| Requirement ID | Covered By Task ID(s) | Verification Method |
| :--- | :--- | :--- |
| ... | ... | ... |
`;
}

/** 单张原子任务卡（`tasks/T*.md`）初始模板 */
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

  if (language === 'zh-CN') {
    return `${frontmatter}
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
  }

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

/** Stage 5（本地沙箱实证报告）初始模板 */
export function renderVerifyReportTemplate(
  title: string,
  language: ArtifactLanguage = 'en'
): string {
  if (language === 'zh-CN') {
    return `# 04. 本地验收报告: ${title}

## 1. 验收范围与回归检查
- 当前期、验收边界、实际命令和结果：...

## 2. 真实运行探测
- 启动命令、实际探测、观察结果、清理：...

## 3. 验收结论
- 本期结论和证据：...
- 整体交付状态与后续项：...
`;
  }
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

/** Stage 6（变更归档总结）三节统一模板 */
export function renderSummaryTemplate(
  title: string,
  language: ArtifactLanguage = 'en'
): string {
  if (language === 'zh-CN') {
    return `# 05. 归档总结: ${title}

## 1. 已交付能力与边界
- ...

## 2. 核心文件与契约变更
- ...

## 3. 已沉淀的决策与死路
- ...
`;
  }
  return `# 05. Change Archive Summary: ${title}

## 1. Delivered Capabilities
- ...

## 2. Core File & Contract Changes
- ...

## 3. Key Decisions & Dead-ends Promoted to Project Context
- ...
`;
}

/**
 * 幂等初始化目标项目的 `.sdd/` 工作区。
 * - 不覆盖已有的 `project-context.md` 或历史变更产物；
 * - 自动写入 `.sdd/.gitignore` 忽略本地临时文件哈希快照（`.snapshots.json`）。
 */
export function initWorkspace(
  projectRoot: string,
  options: {
    projectName?: string;
    defaultTrack?: TrackType;
    hosts?: HostType[];
    tools?: string;
    artifactLanguage?: ArtifactLanguage;
    profile?: ProfileType;
    delivery?: DeliveryMode;
    scope?: 'project' | 'global';
    dryRun?: boolean;
    force?: boolean;
    uninstall?: boolean;
    portableLauncher?: boolean;
    customHome?: string;
  } = {}
): { config: SddProjectConfig; createdNew: boolean; hostAdapt: HostAdaptResult } {
  const configPath = getConfigPath(projectRoot);
  const projectName = options.projectName?.trim() || basename(projectRoot) || 'project';
  let config: SddProjectConfig;
  const hadConfig = existsSync(configPath);
  let createdNew = false;

  if (hadConfig) {
    config = readProjectConfig(projectRoot);
    if (options.defaultTrack) config.defaultTrack = options.defaultTrack;
    if (options.hosts && options.hosts.length > 0) config.hosts = options.hosts;
    if (options.artifactLanguage) config.artifactLanguage = options.artifactLanguage;
    if (options.profile) config.profile = options.profile;
    if (options.delivery) config.delivery = options.delivery;
  } else {
    config = createDefaultProjectConfig(
      projectName,
      options.defaultTrack ?? 'standard',
      options.hosts ?? []
    );
    config.artifactLanguage = options.artifactLanguage ?? 'zh-CN';
    if (options.profile) config.profile = options.profile;
    if (options.delivery) config.delivery = options.delivery;
    createdNew = !options.dryRun && !options.uninstall;
  }

  if (!options.dryRun && !options.uninstall) {
    const sddRoot = getSddRoot(projectRoot);
    mkdirSync(join(sddRoot, 'changes'), { recursive: true });
    mkdirSync(join(sddRoot, 'specs'), { recursive: true });
    ensureSddGitignore(projectRoot);
    const sddGitignorePath = join(sddRoot, '.gitignore');
    const curIgnore = existsSync(sddGitignorePath) ? readFileSync(sddGitignorePath, 'utf8') : '';
    if (!curIgnore.includes('.snapshots.json')) {
      writeTextFileAtomic(
        sddGitignorePath,
        `${curIgnore.trimEnd()}\nchanges/*/.snapshots.json\n*.tmp\n`
      );
    }
  }

  const adaptOpts: HostAdaptOptions = {
    profile: options.profile ?? config.profile ?? 'core',
    delivery: options.delivery ?? config.delivery ?? 'both',
    scope: options.scope,
    dryRun: options.dryRun,
    force: options.force,
    uninstall: options.uninstall,
    portableLauncher: options.portableLauncher,
  };

  const effectiveHosts =
    options.hosts && options.hosts.length > 0 ? options.hosts : config.hosts;
  const effectiveTools =
    options.tools !== undefined
      ? options.tools
      : options.uninstall && config.aiTools && config.aiTools.length > 0
        ? config.aiTools.join(',')
        : undefined;

  const hostAdapt = installHostAdapters(
    projectRoot,
    effectiveHosts ?? [],
    effectiveTools,
    adaptOpts
  );

  if (!options.dryRun && options.uninstall && hadConfig) {
    config.aiTools = [];
    config.hosts = [];
    writeProjectConfig(projectRoot, config);
    forgetKnownProject(projectRoot, options.customHome);
  } else if (!options.dryRun && !options.uninstall) {
    if (hostAdapt.configuredTools.length > 0 || options.tools === 'none') {
      config.aiTools = hostAdapt.configuredTools;
    }
    writeProjectConfig(projectRoot, config);

    const projectContextPath = getProjectContextPath(projectRoot);
    if (!existsSync(projectContextPath)) {
      writeTextFileAtomic(
        projectContextPath,
        renderDefaultProjectContext(config.projectName, config.artifactLanguage)
      );
    }
    rememberKnownProject(projectRoot, options.customHome);
  }
  return { config, createdNew, hostAdapt };
}

export function readProjectConfig(projectRoot: string): SddProjectConfig {
  const configPath = getConfigPath(projectRoot);
  if (!existsSync(configPath)) {
    throw new SddCliError('SDD_NOT_INITIALIZED', 'Run "sdd init" first.', {
      target: '.sdd/config.json',
      fix: 'sdd init',
    });
  }
  return JSON.parse(readFileSync(configPath, 'utf8')) as SddProjectConfig;
}

export function writeProjectConfig(projectRoot: string, config: SddProjectConfig): void {
  writeTextFileAtomic(getConfigPath(projectRoot), JSON.stringify(config, null, 2) + '\n');
}

export function getArtifactLanguage(projectRoot: string): ArtifactLanguage {
  return readProjectConfig(projectRoot).artifactLanguage === 'zh-CN' ? 'zh-CN' : 'en';
}

/**
 * 解析当前活动变更 ID：优先从按分支隔离的 `.sdd/.local/session.json` / `SDD_CHANGE` / Git 分支名推导，
 * 并无缝兼容旧版 `config.activeChangeId`。
 */
export function resolveActiveChangeId(
  projectRoot: string,
  explicitChangeId?: string
): string {
  const config = readProjectConfig(projectRoot);
  return resolveSessionActiveChangeId(projectRoot, {
    explicitChangeId: explicitChangeId?.trim() || undefined,
    configActiveChangeId: config.activeChangeId,
  });
}
/**
 * 开启一个新需求变更，或通过 `--switch` 切换当前活动变更指针。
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
    const targetId = assertValidChangeId(options.switchTo);
    const state = readChangeState(projectRoot, targetId);
    writeLocalSessionActiveChange(projectRoot, targetId);
    return state;
  }

  const title = options.title?.trim();
  if (!title && !options.changeId?.trim()) {
    throw new SddCliError('MISSING_TITLE', 'Please provide a change title or --id.', {
      fix: 'sdd propose "feat-title" --id feat-title',
    });
  }

  const changeId = options.changeId?.trim()
    ? assertValidChangeId(options.changeId)
    : slugifyChangeId(title!);
  const track = options.track ?? config.defaultTrack ?? 'standard';
  const changeDir = getChangeDir(projectRoot, changeId);
  const statePath = getStatePath(projectRoot, changeId);

  if (existsSync(statePath)) {
    writeLocalSessionActiveChange(projectRoot, changeId);
    return readChangeState(projectRoot, changeId);
  }

  mkdirSync(join(changeDir, 'tasks'), { recursive: true });
  const state = createInitialChangeState(changeId, title ?? changeId, track, options.nowIso);

  const stage1Path = join(changeDir, '01-explore-and-req.md');
  if (!existsSync(stage1Path)) {
    writeTextFileAtomic(
      stage1Path,
      renderExploreAndReqTemplate(state.title, track, config.artifactLanguage)
    );
  }

  writeChangeState(projectRoot, state, undefined, options.nowIso);
  writeLocalSessionActiveChange(projectRoot, changeId);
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

/**
 * 原子化保存 `state.json` 并同步刷新 `context-digest.md` 头部（及可选笔记追加）。
 */
export function writeChangeState(
  projectRoot: string,
  state: ChangeState,
  notes?: NoteAppendInput,
  nowIso?: string
): void {
  const changeDir = getChangeDir(projectRoot, state.changeId);
  mkdirSync(join(changeDir, 'tasks'), { recursive: true });
  state.updatedAt = nowIso ?? new Date().toISOString();
  const statePath = getStatePath(projectRoot, state.changeId);
  writeTextFileAtomic(statePath, JSON.stringify(state, null, 2) + '\n');

  const digestPath = getDigestPath(projectRoot, state.changeId);
  const existingDigest = existsSync(digestPath) ? readFileSync(digestPath, 'utf8') : '';
  const updatedDigest = updateDigestContent(
    existingDigest,
    state,
    notes,
    getArtifactLanguage(projectRoot)
  );
  writeTextFileAtomic(digestPath, updatedDigest);
}

/** 供 `sdd list` 展示的单条变更摘要信息 */
export interface WorkspaceChangeSummary {
  id: string;
  title: string;
  track: TrackType;
  stage: ChangeState['stage'];
  approvalStatus: ChangeState['approvalStatus'];
  completedTasks: number;
  totalTasks: number;
  updatedAt: string;
  isActive: boolean;
  archived: boolean;
}

/**
 * 扫描 `.sdd/changes/`（及可选 `.sdd/changes/archive/`）返回所有变更进度列表。
 */
export function listWorkspaceChanges(
  projectRoot: string,
  includeArchived: boolean = false
): WorkspaceChangeSummary[] {
  let currentActiveId: string | null = null;
  if (existsSync(getConfigPath(projectRoot))) {
    try {
      currentActiveId = resolveActiveChangeId(projectRoot);
    } catch {
      currentActiveId = readProjectConfig(projectRoot).activeChangeId ?? null;
    }
  }
  const changesRoot = join(getSddRoot(projectRoot), 'changes');
  if (!existsSync(changesRoot)) return [];

  const items: WorkspaceChangeSummary[] = [];

  const collectFromDir = (baseDir: string, isArchiveFolder: boolean): void => {
    if (!existsSync(baseDir)) return;
    const dirs = readdirSync(baseDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && (isArchiveFolder || d.name !== 'archive'))
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const dir of dirs) {
      const stateFile = join(baseDir, dir.name, 'state.json');
      if (!existsSync(stateFile)) continue;
      try {
        const parsed = JSON.parse(readFileSync(stateFile, 'utf8'));
        if (!isValidChangeState(parsed)) continue;
        const doneCount = parsed.tasks.filter((t) => t.status === 'done').length;
        items.push({
          id: dir.name,
          title: parsed.title,
          track: parsed.track,
          stage: parsed.stage,
          approvalStatus: parsed.approvalStatus,
          completedTasks: doneCount,
          totalTasks: parsed.tasks.length,
          updatedAt: parsed.updatedAt,
          isActive: !isArchiveFolder && currentActiveId === parsed.changeId,
          archived: isArchiveFolder || parsed.stage === 'archived',
        });
      } catch {
        // 忽略损坏目录，交由 sdd doctor 诊断
      }
    }
  };

  collectFromDir(changesRoot, false);
  if (includeArchived) {
    collectFromDir(join(changesRoot, 'archive'), true);
  }

  return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

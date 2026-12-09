/**
 * @file src/core/schema.ts
 * @description SDD 轻量级导航内核（Lightweight Harness）的核心数据结构、类型契约与路径安全工具。
 *
 * 设计原则（严格遵循 AGENTS.md 与 designs/04-engineering-contracts.md）：
 * 1. 极简状态模型：state.json 仅保留阶段导航、审批门与单卡微循环必需的核心字段，绝不膨胀为重型状态机。
 * 2. 跨平台路径统一：Windows 反斜杠 `\` 与 POSIX 正斜杠 `/` 在入库和比对前统一归一化。
 * 3. 目录边界安全：所有外部传入的 changeId 必须经过白名单字符校验，杜绝 `../` 路径穿越写盘。
 */

/** 研发轨道类型：小改快车道（fast） | 标准功能流（standard） | 长任务分期流（epic） */
export type TrackType = 'fast' | 'standard' | 'epic';

/** SDD 宏观生命周期阶段枚举 */
export type StageName =
  | 'explore_clarify'
  | 'design'
  | 'decompose'
  | 'implement'
  | 'verify'
  | 'archive'
  | 'archived';

/** 阶段、任务卡或微循环子步的执行状态 */
export type ItemStatus = 'todo' | 'doing' | 'done' | 'skipped';

/** 关键咽喉节点的人工确认门状态 */
export type ApprovalStatus = 'working' | 'waiting_human_approval' | 'approved';

/** Stage 4（implement）内部单张任务卡的三步微循环名称 */
export type SubStepName = 'code' | 'test' | 'review';

/** 支持生成项目级适配引导文件的 AI 宿主类型 */
export type HostType = 'claude' | 'codex' | 'cursor' | 'copilot';

/** 项目产物语言类型：简体中文（默认）或英文 */
export type ArtifactLanguage = 'zh-CN' | 'en';

/**
 * 1. 项目级配置文件结构（对应 `.sdd/config.json`）
 * 用于记录默认轨道、产物语言、当前活动变更指针及项目级标准命令。
 */
export interface SddProjectConfig {
  schemaVersion: '1.0';
  projectName: string;
  artifactLanguage?: ArtifactLanguage;
  defaultTrack: TrackType;
  activeChangeId: string | null;
  commands: {
    test: string;
    typecheck: string;
    lint: string;
    build: string;
  };
  hosts: HostType[];
  /** 已接入适配的 AI 编程助手 ID 列表（支持 21+ 主流工具，如 oh-my-pi, claude, cursor, codebuddy, trae 等） */
  aiTools?: string[];
  /** 项目级自定义阶段规则（对标 OpenSpec rules 注入，按阶段自动注入到执行规程中） */
  rules?: Partial<Record<Exclude<StageName, 'archived'>, string[]>>;
}

/**
 * 2. 单张原子任务卡在 `state.json` 中的映射结构
 * 注意：基础元数据由 CLI 自动从 `tasks/T*.md` 顶部的 YAML Frontmatter 同步，严禁 AI 手改 JSON。
 */
export interface TaskStateItem {
  /** 规范任务编号，如 "T01"、"T02" */
  id: string;
  /** 所属分期号（常规任务为 1，Epic 分期任务为 1, 2, ...） */
  phase: number;
  /** 任务简明标题 */
  title: string;
  /** 相对变更目录的 Markdown 文件路径，如 "tasks/T01-schema.md" */
  file: string;
  /** 前置依赖任务 ID 列表（必须满足单向无环 DAG） */
  dependsOn: string[];
  /** 可选：本卡关联的 `02-design.md` 精确章节编号（如 `["3.2", "4.1"]`），供上下文切片器使用 */
  designSections?: string[];
  /** 本卡允许新增或修改的文件路径/目录前缀列表 */
  writeScope: string[];
  /** 本卡独立可执行的验证命令 */
  verifyCmd: string;
  /** 最近一次通过 `verifyCmd` 真实执行验证的 UTC ISO 时间戳凭证 */
  verifiedAt?: string;
  /** 任务卡整体状态 */
  status: ItemStatus;
  /** 单卡内部 `code -> test -> review` 微循环状态 */
  subSteps: {
    code: ItemStatus;
    test: ItemStatus;
    review: ItemStatus;
  };
}

/** 宏观阶段的执行状态与审批元数据 */
export interface StageStateEntry {
  status: ItemStatus;
  artifact?: string;
  approvedAt?: string;
}

/**
 * 3. 变更级唯一状态源（对应 `.sdd/changes/<changeId>/state.json`）
 */
export interface ChangeState {
  schemaVersion: '1.0';
  changeId: string;
  title: string;
  track: TrackType;
  stage: StageName;
  approvalStatus: ApprovalStatus;
  activePhase: number;
  activeTaskId: string | null;
  stages: Record<Exclude<StageName, 'archived'>, StageStateEntry>;
  tasks: TaskStateItem[];
  updatedAt: string;
}

/**
 * 4. `sdd next` / `sdd advance` 返回的渐进式导航动作包（ActionPacket）
 * 核心作用：告诉宿主 AI 当前处于哪一步、只需读哪几个上下文切片、遵循哪份阶段专家规程。
 */
export interface ActionPacket {
  ok: true;
  changeId: string;
  track: TrackType;
  stage: StageName;
  approvalStatus: ApprovalStatus;
  activePhase: number;
  activeTask: {
    id: string;
    title: string;
    currentSubStep: SubStepName;
    writeScope: string[];
    verifyCmd: string;
    verifiedAt?: string;
  } | null;
  artifactLanguage: ArtifactLanguage;
  taskProgress: {
    currentPhase: { done: number; registered: number };
    allRegistered: { done: number; registered: number };
  };
  /** 当前阶段对应的专家 Skill 逻辑路径列表 */
  activeSkillPaths: string[];
  /** 自动内联注入的阶段专家执行规程正文（处于人工确认等待门时自动省略以防抢跑） */
  activeSkillProtocol?: string;
  /** 当前阶段最小必需读取的上下文文件列表 */
  requiredContextFiles: string[];
  /** 项目中已沉淀的活体规格文件列表（`.sdd/specs/<domain>/spec.md`） */
  livingSpecs?: string[];
  /** 针对大型设计文档（>8KB）按当前任务卡自动计算出的精准行号读取选择器与省略章节目录 */
  contextSelectors?: string[];
  /** 当显式传入 `--slice` 时返回的设计文档精准切片正文（含置顶 `§1` 全局红线） */
  designSlice?: string;
  /** 给 AI Agent 或开发者的下一步明确行动指令 */
  instruction: string;
  /** 当处于 `waiting_human_approval` 时需要向用户展示的确认提示 */
  humanCheckpointPrompt: string | null;
}

/**
 * 5. `sdd check` 软检核问题编码枚举
 */
export type CheckIssueCode =
  | 'MISSING_ARTIFACT'
  | 'MISSING_SECTION'
  | 'UNFILLED_PLACEHOLDER'
  | 'EMPTY_TASKS'
  | 'INVALID_FRONTMATTER'
  | 'UNCOVERED_REQUIREMENT'
  | 'BROAD_TASK_SCOPE'
  | 'GIT_SCOPE_UNAVAILABLE'
  | 'OUT_OF_SCOPE_EDIT'
  | 'FAKE_OR_SKIPPED_TEST'
  | 'VERIFY_CMD_FAILED'
  | 'DIGEST_WATERLINE_WARN';

/** 单条检核告警或错误项 */
export interface CheckIssue {
  level: 'warn' | 'error';
  code: CheckIssueCode;
  message: string;
  file?: string;
  suggestion: string;
}

/** `sdd check` 完整检核报告结构 */
export interface CheckReport {
  ok: boolean;
  changeId: string;
  stage: StageName;
  activeTaskId: string | null;
  modifiedFiles: string[];
  outOfScopeFiles: string[];
  issues: CheckIssue[];
}

export const VALID_TRACKS: readonly TrackType[] = ['fast', 'standard', 'epic'];
export const VALID_STAGES: readonly StageName[] = [
  'explore_clarify',
  'design',
  'decompose',
  'implement',
  'verify',
  'archive',
  'archived',
];
export const VALID_HOSTS: readonly HostType[] = ['claude', 'codex', 'cursor', 'copilot'];

/** 系统元数据与全部主流 AI 宿主配置目录前缀（Git 越界检查与非 Git 工作区快照扫描时默认豁免） */
const SYSTEM_EXEMPT_PREFIXES = [
  '.sdd/',
  '.cursor/',
  '.agents/',
  '.claude/',
  '.omp/',
  '.codebuddy/',
  '.trae/',
  '.cline/',
  '.clinerules/',
  '.roo/',
  '.devin/',
  '.windsurf/',
  '.kiro/',
  '.gemini/',
  '.continue/',
  '.qwen/',
  '.lingma/',
  '.qoder/',
  '.opencode/',
  '.dsh/',
  '.kimi-code/',
  '.hermes/',
  '.github/skills/',
  '.github/prompts/',
];

/** 系统元数据单文件白名单（Rule 6.2.1） */
const SYSTEM_EXEMPT_FILES: Record<string, true> = {
  '.sdd': true,
  'AGENTS.md': true,
  'CLAUDE.md': true,
  'HERMES.md': true,
  '.github/copilot-instructions.md': true,
};

/**
 * 将任意相对路径统一归一化为 POSIX 正斜杠格式（去除首尾空白、前导 `./` 与重复斜杠）。
 * 解决 Windows 环境下 `\` 与 Git / YAML `/` 不一致导致的路径匹配失效问题（Rule 6.3）。
 */
export function normalizeRelPath(rawPath: string): string {
  return rawPath
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/\/+/g, '/');
}

/**
 * 判断归一化后的相对路径是否属于 SDD 或宿主引导配置等免检系统文件（Rule 6.2.1）。
 */
export function isExemptSystemFile(relPath: string): boolean {
  const norm = normalizeRelPath(relPath);
  if (!norm) return true;
  if (SYSTEM_EXEMPT_FILES[norm]) return true;
  if (norm.startsWith('.github/prompts/sdd-')) return true;
  return SYSTEM_EXEMPT_PREFIXES.some((prefix) => norm.startsWith(prefix));
}

/**
 * 判断工作区改动文件路径 `relFilePath` 是否落在任务卡声明的 `scopeEntry` 允许范围内（Rule 6.2.3）。
 * 支持精确文件路径、目录前缀（`src/services/` 或 `src/services`）以及尾部通配符（`src/**`、`src/*`）。
 */
export function matchesWriteScope(relFilePath: string, scopeEntry: string): boolean {
  const fileNorm = normalizeRelPath(relFilePath);
  let scopeNorm = normalizeRelPath(scopeEntry);
  if (!scopeNorm || !fileNorm) return false;

  if (scopeNorm === '*' || scopeNorm === '**' || scopeNorm === '.') {
    return true;
  }

  // 处理尾部 glob 通配符：`src/core/**` 或 `src/core/*` 视为目录前缀匹配
  if (scopeNorm.endsWith('/**')) {
    const dirPrefix = scopeNorm.slice(0, -2); // 保留末尾 '/'
    return fileNorm.startsWith(dirPrefix) || fileNorm === dirPrefix.slice(0, -1);
  }
  if (scopeNorm.endsWith('/*')) {
    const dirPrefix = scopeNorm.slice(0, -1);
    return fileNorm.startsWith(dirPrefix);
  }

  // 显式以 `/` 结尾的目录前缀
  if (scopeNorm.endsWith('/')) {
    return fileNorm.startsWith(scopeNorm) || fileNorm === scopeNorm.slice(0, -1);
  }

  // 精确文件路径匹配
  if (fileNorm === scopeNorm) {
    return true;
  }

  // 隐式目录前缀匹配（例如 writeScope 写了 `src/v1.0` 或 `.github/workflows` 而未带末尾 `/`）
  // 注意：普通文件不可能作为另一个路径的父目录段，因此直接检查 `${scopeNorm}/` 前缀安全且兼容含 `.` 的目录名
  if (fileNorm.startsWith(`${scopeNorm}/`)) {
    return true;
  }

  return false;
}

/**
 * 校验 `changeId` 安全性，防止通过 `--id "../../outside"` 发生目录穿越写盘。
 * 仅允许字母、数字开头，由字母、数字、点、下划线、短横线组成（最长 64 字符），且严禁包含 `..`。
 */
export function assertValidChangeId(rawId: string): string {
  const trimmed = rawId.trim();
  if (
    !trimmed ||
    trimmed.includes('..') ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(trimmed)
  ) {
    throw new Error(
      `INVALID_CHANGE_ID: "${rawId}" is invalid. Use 1-64 ASCII letters, digits, ".", "_", or "-" without "..".`
    );
  }
  return trimmed;
}

/**
 * 将人类可读的需求标题安全转换为文件夹友好的 `changeId` slug。
 * 若标题包含中文字符，则提取可用的 ASCII 前缀并附加确定性的 6 位短哈希，保证目录名跨平台安全。
 */
export function slugifyChangeId(input: string): string {
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned || /[\u4e00-\u9fa5]/.test(cleaned)) {
    const asciiPart = input
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    const suffix = Math.abs(hashString(input)).toString(36).slice(0, 6);
    return asciiPart ? `${asciiPart}-${suffix}` : `change-${suffix}`;
  }
  return cleaned.slice(0, 64);
}

/** DJB2 变体轻量字符串哈希，用于为纯中文标题生成稳定的短后缀 */
function hashString(str: string): number {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 33) ^ str.charCodeAt(i);
  }
  return hash | 0;
}

/**
 * 创建默认的 `.sdd/config.json` 配置对象。
 */
export function createDefaultProjectConfig(
  projectName: string,
  defaultTrack: TrackType = 'standard',
  hosts: HostType[] = ['claude', 'codex']
): SddProjectConfig {
  return {
    schemaVersion: '1.0',
    projectName: projectName.trim() || 'project',
    defaultTrack,
    activeChangeId: null,
    commands: {
      test: 'npm test',
      typecheck: 'npm run typecheck',
      lint: 'npm run lint',
      build: 'npm run build',
    },
    hosts,
  };
}

/**
 * 为新建需求变更初始化 `ChangeState` 状态对象。
 * 若轨道为 `fast`，则自动将 `design` 与 `decompose` 阶段预置为 `skipped`。
 */
export function createInitialChangeState(
  changeId: string,
  title: string,
  track: TrackType = 'standard',
  nowIso: string = new Date().toISOString()
): ChangeState {
  const validId = assertValidChangeId(changeId);
  const isFast = track === 'fast';
  return {
    schemaVersion: '1.0',
    changeId: validId,
    title: title.trim() || validId,
    track,
    stage: 'explore_clarify',
    approvalStatus: 'working',
    activePhase: 1,
    activeTaskId: null,
    stages: {
      explore_clarify: { status: 'doing', artifact: '01-explore-and-req.md' },
      design: { status: isFast ? 'skipped' : 'todo', artifact: '02-design.md' },
      decompose: { status: isFast ? 'skipped' : 'todo', artifact: '03-tasks.md' },
      implement: { status: 'todo' },
      verify: { status: 'todo', artifact: '04-verify-report.md' },
      archive: { status: 'todo', artifact: '05-summary.md' },
    },
    tasks: [],
    updatedAt: nowIso,
  };
}

/**
 * 运行时校验未知 JSON 对象是否为合法的 `ChangeState` 结构，防止损坏的状态文件导致异常扩散。
 */
export function isValidChangeState(obj: unknown): obj is ChangeState {
  if (!obj || typeof obj !== 'object') return false;
  const candidate = obj as Record<string, unknown>;
  return (
    candidate.schemaVersion === '1.0' &&
    typeof candidate.changeId === 'string' &&
    VALID_TRACKS.includes(candidate.track as TrackType) &&
    VALID_STAGES.includes(candidate.stage as StageName) &&
    Array.isArray(candidate.tasks) &&
    typeof candidate.stages === 'object' &&
    candidate.stages !== null
  );
}

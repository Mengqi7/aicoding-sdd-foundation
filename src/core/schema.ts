/**
 * @file src/core/schema.ts
 * @description Core TypeScript contracts, state initializers, and path normalization utilities
 *              for the Lightweight SDD Harness, strictly following designs/04-engineering-contracts.md.
 */

/** Track types: fast track for small fixes, standard feature flow, or epic phased flow */
export type TrackType = 'fast' | 'standard' | 'epic';

/** Macro SDD workflow stages */
export type StageName =
  | 'explore_clarify'
  | 'design'
  | 'decompose'
  | 'implement'
  | 'verify'
  | 'archive'
  | 'archived';

/** Execution status of a stage, task, or micro-step */
export type ItemStatus = 'todo' | 'doing' | 'done' | 'skipped';

/** Human-in-the-loop approval checkpoint status */
export type ApprovalStatus = 'working' | 'waiting_human_approval' | 'approved';

/** Single-card micro-loop sub-step names inside the implement stage */
export type SubStepName = 'code' | 'test' | 'review';

/** Supported AI Agent host types */
export type HostType = 'claude' | 'codex' | 'cursor' | 'copilot';

export type ArtifactLanguage = 'zh-CN' | 'en';

/** 1. Project-level configuration (.sdd/config.json) */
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
}

/** 2. Single task card state item inside state.json */
export interface TaskStateItem {
  id: string;
  phase: number;
  title: string;
  file: string;
  dependsOn: string[];
  writeScope: string[];
  verifyCmd: string;
  status: ItemStatus;
  subSteps: {
    code: ItemStatus;
    test: ItemStatus;
    review: ItemStatus;
  };
}

/** Stage metadata inside ChangeState */
export interface StageStateEntry {
  status: ItemStatus;
  artifact?: string;
  approvedAt?: string;
}

/** 3. Change-level single source of state (.sdd/changes/<changeId>/state.json) */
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

/** 4. Progressive navigation action packet returned by `sdd next` */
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
  } | null;
  artifactLanguage: ArtifactLanguage;
  taskProgress: {
    currentPhase: { done: number; registered: number };
    allRegistered: { done: number; registered: number };
  };
  activeSkillPaths: string[];
  activeSkillProtocol?: string;
  requiredContextFiles: string[];
  instruction: string;
  humanCheckpointPrompt: string | null;
}

/** 5. Non-strict soft check issue and report returned by `sdd check` */
export type CheckIssueCode =
  | 'MISSING_ARTIFACT'
  | 'MISSING_SECTION'
  | 'EMPTY_TASKS'
  | 'INVALID_FRONTMATTER'
  | 'UNCOVERED_REQUIREMENT'
  | 'GIT_SCOPE_UNAVAILABLE'
  | 'OUT_OF_SCOPE_EDIT'
  | 'VERIFY_CMD_FAILED';
export interface CheckIssue {
  level: 'warn' | 'error';
  code: CheckIssueCode;
  message: string;
  file?: string;
  suggestion: string;
}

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

/**
 * Normalizes a relative path to POSIX forward slashes, stripping leading `./` and whitespace.
 * Rule 6.3 in designs/04-engineering-contracts.md.
 */
export function normalizeRelPath(rawPath: string): string {
  return rawPath
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/\/+/g, '/');
}

/**
 * Generates a URL/folder-safe slug from a human title or change ID.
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
      .replace(/^-+|-+$/g, '');
    const suffix = Math.abs(hashString(input)).toString(36).slice(0, 6);
    return asciiPart ? `${asciiPart}-${suffix}` : `change-${suffix}`;
  }
  return cleaned.slice(0, 64);
}

function hashString(str: string): number {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 33) ^ str.charCodeAt(i);
  }
  return hash | 0;
}

/**
 * Creates a default project configuration (.sdd/config.json).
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
 * Creates an initial ChangeState for a newly started change.
 */
export function createInitialChangeState(
  changeId: string,
  title: string,
  track: TrackType = 'standard',
  nowIso: string = new Date().toISOString()
): ChangeState {
  const isFast = track === 'fast';
  return {
    schemaVersion: '1.0',
    changeId,
    title: title.trim() || changeId,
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
 * Validates whether an unknown parsed JSON object is a valid ChangeState.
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

/**
 * @file src/core/lifecycle.ts
 * @description 严格校验（Fail-Closed）的纯声明式生命周期 Agent 指令钩子引擎（对齐 OpenSpec `src/core/lifecycle.ts`）。
 *
 * 安全红线（落实首席系统架构师与安全审计结论）：
 * - `.sdd/config.json` 随 Git 版本库提交共享。本引擎 **严禁** 解析或执行任何 Shell 命令字段（如 `command`、`shell`、`exec`、`script`），
 *   一旦在 `lifecycle` 配置中检测到可执行命令键，立即返回结构化校验错误（`LIFECYCLE_SHELL_FORBIDDEN`），从根源上杜绝 Git Clone 供应链 RCE！
 * - 钩子配置解析器与普通配置读取完全隔离：无效的 `lifecycle` 配置仅在指令装配与 `sdd doctor` 时报告精确修复提示，绝不拖垮基础查询命令。
 */

import {
  type BuiltInLifecycleHook,
  type LifecycleConfig,
  type ResolvedLifecycleAction,
  type StageName,
} from './schema.ts';

export const BUILTIN_LIFECYCLE_HOOKS: readonly BuiltInLifecycleHook[] = [
  'change.create.before',
  'change.create.completed',
  'change.propose.before',
  'change.propose.completed',
  'change.apply.before',
  'change.apply.completed',
  'change.verify.before',
  'change.verify.completed',
  'change.archive.before',
  'change.archive.completed',
];

const FORBIDDEN_EXEC_KEYS = new Set(['command', 'cmd', 'shell', 'exec', 'script', 'run']);
const ALLOWED_ACTION_KEYS = new Set(['title', 'description', 'instructions']);
const ALLOWED_TRIGGER_KEYS = new Set(['on', 'action', 'mode']);

export type LifecycleValidationResult =
  | { status: 'unconfigured' }
  | { status: 'ok'; config: LifecycleConfig }
  | { status: 'invalid'; issues: string[] };

function isValidHookName(hook: string): boolean {
  if ((BUILTIN_LIFECYCLE_HOOKS as readonly string[]).includes(hook)) return true;
  if (!hook.startsWith('custom.')) return false;
  const rest = hook.slice('custom.'.length);
  return (
    rest.length > 0 &&
    rest.split('.').every((seg) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(seg))
  );
}

/**
 * 严格校验未知的 `rawLifecycle` 对象是否为安全的纯声明式 `LifecycleConfig`。
 */
export function validateLifecycleConfig(rawLifecycle: unknown): LifecycleValidationResult {
  if (rawLifecycle === undefined || rawLifecycle === null) {
    return { status: 'unconfigured' };
  }
  if (typeof rawLifecycle !== 'object' || Array.isArray(rawLifecycle)) {
    return {
      status: 'invalid',
      issues: ['`lifecycle` must be an object containing `actions` and `triggers`.'],
    };
  }

  const obj = rawLifecycle as Record<string, unknown>;
  const issues: string[] = [];

  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_EXEC_KEYS.has(key)) {
      issues.push(
        `LIFECYCLE_SHELL_FORBIDDEN: Top-level key "${key}" is forbidden. Lifecycle hooks only support declarative Agent instructions, never shell execution.`
      );
    } else if (key !== 'actions' && key !== 'triggers') {
      issues.push(`Unknown key "lifecycle.${key}". Allowed keys: actions, triggers.`);
    }
  }

  const rawActions = obj.actions;
  const validActions: LifecycleConfig['actions'] = {};
  if (!rawActions || typeof rawActions !== 'object' || Array.isArray(rawActions)) {
    issues.push('`lifecycle.actions` must be a non-empty object mapping action IDs to instruction definitions.');
  } else {
    for (const [actionId, rawDef] of Object.entries(rawActions as Record<string, unknown>)) {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(actionId)) {
        issues.push(`Invalid lifecycle action ID "${actionId}": must be kebab-case.`);
        continue;
      }
      if (!rawDef || typeof rawDef !== 'object' || Array.isArray(rawDef)) {
        issues.push(`Action "lifecycle.actions.${actionId}" must be an object.`);
        continue;
      }
      const defObj = rawDef as Record<string, unknown>;
      for (const k of Object.keys(defObj)) {
        if (FORBIDDEN_EXEC_KEYS.has(k)) {
          issues.push(
            `LIFECYCLE_SHELL_FORBIDDEN: Executable field "lifecycle.actions.${actionId}.${k}" is strictly forbidden to prevent Git-clone RCE. Use declarative "instructions" instead.`
          );
        } else if (!ALLOWED_ACTION_KEYS.has(k)) {
          issues.push(`Unknown key "lifecycle.actions.${actionId}.${k}".`);
        }
      }
      const instructions = typeof defObj.instructions === 'string' ? defObj.instructions.trim() : '';
      if (!instructions) {
        issues.push(`Action "lifecycle.actions.${actionId}" must define a non-empty "instructions" string.`);
        continue;
      }
      validActions[actionId] = {
        ...(typeof defObj.title === 'string' && defObj.title.trim()
          ? { title: defObj.title.trim() }
          : {}),
        ...(typeof defObj.description === 'string' && defObj.description.trim()
          ? { description: defObj.description.trim() }
          : {}),
        instructions,
      };
    }
  }

  const rawTriggers = obj.triggers;
  const validTriggers: LifecycleConfig['triggers'] = [];
  if (!Array.isArray(rawTriggers)) {
    issues.push('`lifecycle.triggers` must be an array of { on, action, mode } items.');
  } else {
    rawTriggers.forEach((rawTrig, idx) => {
      if (!rawTrig || typeof rawTrig !== 'object' || Array.isArray(rawTrig)) {
        issues.push(`Trigger at lifecycle.triggers[${idx}] must be an object.`);
        return;
      }
      const tObj = rawTrig as Record<string, unknown>;
      for (const k of Object.keys(tObj)) {
        if (FORBIDDEN_EXEC_KEYS.has(k)) {
          issues.push(
            `LIFECYCLE_SHELL_FORBIDDEN: Executable field "lifecycle.triggers[${idx}].${k}" is forbidden.`
          );
        } else if (!ALLOWED_TRIGGER_KEYS.has(k)) {
          issues.push(`Unknown key "lifecycle.triggers[${idx}].${k}".`);
        }
      }
      const onHook = typeof tObj.on === 'string' ? tObj.on.trim() : '';
      const actionId = typeof tObj.action === 'string' ? tObj.action.trim() : '';
      const mode = tObj.mode === 'suggest' || tObj.mode === 'auto' ? tObj.mode : null;

      if (!isValidHookName(onHook)) {
        issues.push(
          `Invalid hook "${onHook}" at lifecycle.triggers[${idx}].on. Use a built-in hook or "custom.<kebab-name>".`
        );
      }
      if (!actionId || !validActions[actionId]) {
        issues.push(
          `Trigger lifecycle.triggers[${idx}] references undefined action "${actionId}".`
        );
      }
      if (!mode) {
        issues.push(`Trigger lifecycle.triggers[${idx}].mode must be "suggest" or "auto".`);
      }
      if (isValidHookName(onHook) && actionId && validActions[actionId] && mode) {
        validTriggers.push({
          on: onHook as LifecycleConfig['triggers'][number]['on'],
          action: actionId,
          mode,
        });
      }
    });
  }

  if (issues.length > 0) {
    return { status: 'invalid', issues };
  }
  return {
    status: 'ok',
    config: { actions: validActions, triggers: validTriggers },
  };
}

/**
 * 解析指定钩子名称对应的声明式生命周期动作列表。
 */
export function resolveLifecycleHookActions(
  rawLifecycle: unknown,
  hooks: string[]
): { actions: ResolvedLifecycleAction[]; errors: string[] } {
  const validated = validateLifecycleConfig(rawLifecycle);
  if (validated.status === 'unconfigured') {
    return { actions: [], errors: [] };
  }
  if (validated.status === 'invalid') {
    return { actions: [], errors: validated.issues };
  }

  const hookSet = new Set(hooks);
  const actions: ResolvedLifecycleAction[] = [];
  for (const trig of validated.config.triggers) {
    if (!hookSet.has(trig.on)) continue;
    const def = validated.config.actions[trig.action];
    if (!def) continue;
    actions.push({
      id: trig.action,
      hook: trig.on,
      mode: trig.mode,
      title: def.title ?? trig.action,
      ...(def.description ? { description: def.description } : {}),
      instructions: def.instructions,
    });
  }
  return { actions, errors: [] };
}

/** 将当前宏观阶段映射为对应的标准生命周期钩子列表 */
export function getLifecycleHooksForStage(stage: StageName): BuiltInLifecycleHook[] {
  switch (stage) {
    case 'explore_clarify':
      return ['change.create.before', 'change.propose.before'];
    case 'design':
      return ['change.create.completed', 'change.propose.before'];
    case 'decompose':
      return ['change.propose.completed'];
    case 'implement':
      return ['change.apply.before'];
    case 'verify':
      return ['change.apply.completed', 'change.verify.before'];
    case 'archive':
      return ['change.verify.completed', 'change.archive.before'];
    case 'archived':
      return ['change.archive.completed'];
    default:
      return [];
  }
}

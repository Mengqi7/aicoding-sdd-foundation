/**
 * @file src/cli/args.ts
 * @description SDD 声明式命令/旗标注册表与类型安全命令行参数解析器。
 *
 * 工程意义：
 * 1. 唯一权威命令清单（`CLI_COMMAND_SPECS` & `KNOWN_CLI_FLAGS`）：供自动 `--help` 渲染器及
 *    `tests/governance/docs-and-skills-claims.test.ts` 防腐败门禁测试直接导入断言，杜绝文档与代码失步！
 * 2. 防止布尔开关误吞后续位置参数，同时允许值参数（如 `--decision "--foo"`）合法以 `--` 开头。
 */

export interface ParsedCliArgs {
  command: string;
  positionals: string[];
  flags: Record<string, string | boolean>;
}

export interface CliCommandSpec {
  /** 主命令名 */
  name: string;
  /** 兼容别名（如 `next` -> `status`，`install` -> `init --scope global`） */
  aliases?: string[];
  summary: string;
  usage: string;
  supportedFlags: string[];
}

/**
 * 收敛后的 12 个核心命令契约注册表（附完整向后兼容别名）。
 */
export const CLI_COMMAND_SPECS: readonly CliCommandSpec[] = [
  {
    name: 'install',
    summary: '将 SDD 引擎独立安装至 C 盘用户目录 ~/.sdd/bin（不在业务项目留代码），支持 Git 源/本地源/二进制安装',
    usage: 'sdd install [--from <git-url|local-dir>] [--branch <name>] [--home <dir>] [--prefer-binary] [--global-only] [--no-path]',
    supportedFlags: ['from', 'branch', 'home', 'prefer-binary', 'global-only', 'no-path', 'profile', 'dry-run', 'force', 'uninstall', 'json'],
  },
  {
    name: 'upgrade',
    aliases: ['self-update'],
    summary: '一键拉取最新推送代码重新编译 ~/.sdd/runtime，并自动刷新本机所有已接入项目的 Prompts 与 Skills',
    usage: 'sdd upgrade [--from <git-url|local-dir>] [--branch <name>] [--home <dir>] [--no-sync-projects] [--force]',
    supportedFlags: ['from', 'branch', 'home', 'prefer-binary', 'no-sync-projects', 'no-path', 'force', 'json'],
  },
  {
    name: 'init',
    summary: '在当前业务项目中零代码侵入初始化 .sdd/ 与当前 IDE 的 prompts + skills（如 --tools copilot）',
    usage: 'sdd init [--tools <list|all|none>] [--profile <core|full>] [--delivery <skills|commands|both>] [--lang <zh-CN|en>] [--dry-run] [--force] [--uninstall]',
    supportedFlags: ['name', 'project', 'track', 'hosts', 'tools', 'lang', 'language', 'profile', 'delivery', 'scope', 'portable-launcher', 'dry-run', 'force', 'uninstall', 'home', 'root', 'json'],
  },
  {
    name: 'update',
    summary: '基于内容指纹刷新当前项目（或 --all 本机全部已登记项目）的 AI 助手技能与命令（保留用户手改文件）',
    usage: 'sdd update [--all] [--tools <list>] [--profile <core|full>] [--delivery <skills|commands|both>] [--dry-run] [--force]',
    supportedFlags: ['all', 'tools', 'profile', 'delivery', 'portable-launcher', 'home', 'dry-run', 'force', 'root', 'json'],
  },
  {
    name: 'setup-prompt',
    summary: '输出可一键粘贴给 AI 编程助手的自动化安装与项目初始化提示词（对标 OpenSpec Setup Prompt）',
    usage: 'sdd setup-prompt [--git-url <url>] [--json]',
    supportedFlags: ['git-url', 'from', 'json'],
  },
  {
    name: 'doctor',
    summary: '诊断工作区健康度、环境兼容、生命周期钩子合法性、并行变更冲突与跨仓引用可达性',
    usage: 'sdd doctor [--json]',
    supportedFlags: ['root', 'json'],
  },
  {
    name: 'propose',
    aliases: ['start'],
    summary: '一键创建完整规划骨架，或 --finish 提交编码前唯一蓝图确认门（start 为分步兼容模式）',
    usage: 'sdd propose "<标题>" [--id <slug>] [--track <fast|standard|epic>] [--spec <domain>] [--finish]',
    supportedFlags: ['id', 'title', 'track', 'spec', 'finish', 'switch', 'force', 'reason', 'root', 'json'],
  },
  {
    name: 'status',
    aliases: ['next', 'handoff'],
    summary: '查看实时规划图/任务进度、获取内联专家规程、作用域死路预警、大文档切片或跨会话交接胶囊',
    usage: 'sdd status [--change <id>] [--slice] [--graph] [--handoff] [--json]',
    supportedFlags: ['change', 'slice', 'graph', 'handoff', 'note', 'root', 'json'],
  },
  {
    name: 'instructions',
    summary: '按产物节点（proposal/specs/design/tasks/verify/summary/apply）编译输出单步精准指令包',
    usage: 'sdd instructions [artifactId|apply] [--change <id>] [--json]',
    supportedFlags: ['change', 'root', 'json'],
  },
  {
    name: 'done',
    aliases: ['advance'],
    summary: '单卡一键完成实测、反假测扫描、基线差分校验、回执签发与快照锁卡（advance 为细粒度兼容模式）',
    usage: 'sdd done [T01] [--run-verify] [--force --reason "..."]',
    supportedFlags: ['change', 'run-verify', 'approve', 'next-phase', 'skip-to', 'back-to', 'force', 'reason', 'root', 'json'],
  },
  {
    name: 'revert-card',
    summary: '将当前激活任务卡开工以来的净增量改动字节级无损回滚（保护卡前未提交工作），并自动打标记录死路',
    usage: 'sdd revert-card [--note "<失败原因>"] [--scope <glob>] [--change <id>]',
    supportedFlags: ['change', 'note', 'reason', 'scope', 'root', 'json'],
  },
  {
    name: 'note',
    summary: '向 context-digest.md 追加架构决策或自动带文件作用域的死路记忆',
    usage: 'sdd note [--decision "..."] [--dead-end "..."] [--handoff "..."] [--scope <glob>]',
    supportedFlags: ['change', 'decision', 'dead-end', 'handoff', 'scope', 'root', 'json'],
  },
  {
    name: 'check',
    aliases: ['validate'],
    summary: '执行基线差分越界检查、反假测扫描、规格语义校验（validate）、导出净室评审包（--packet）或 CI 门禁（--ci）',
    usage: 'sdd check [--run-verify] [--packet] [--ci [--base <ref>] [--strict] [--skip-tests]]',
    supportedFlags: ['change', 'run-verify', 'packet', 'ci', 'base', 'strict', 'skip-tests', 'all', 'root', 'json'],
  },
  {
    name: 'list',
    summary: '查看全部活动变更、历史归档变更或 .sdd/specs/ 活体系统规格列表',
    usage: 'sdd list [--specs] [--archived] [--json]',
    supportedFlags: ['specs', 'archived', 'root', 'json'],
  },
  {
    name: 'show',
    summary: '查看单个变更详情、本仓活体规格或跨仓只读引用规格（--ref <id>）',
    usage: 'sdd show [id|domain] [--type <change|spec>] [--ref <repoId>] [--json]',
    supportedFlags: ['type', 'ref', 'change', 'root', 'json'],
  },
  {
    name: 'sync',
    summary: '将变更的四向增量规格（ADDED/MODIFIED/REMOVED/RENAMED）合并至 .sdd/specs/ 主规格库',
    usage: 'sdd sync [--change <id>] [--json]',
    supportedFlags: ['change', 'root', 'json'],
  },
  {
    name: 'archive',
    summary: '预检并合并活体规格，将已完成变更迁入 .sdd/changes/archive/（支持 --bulk 事务级批量归档）',
    usage: 'sdd archive [--change <id>] [--bulk] [--force] [--json]',
    supportedFlags: ['change', 'bulk', 'force', 'root', 'json'],
  },
];

/** 纯布尔开关旗标白名单（防止吞噬后续位置参数） */
export const BOOLEAN_FLAGS: Readonly<Record<string, true>> = {
  json: true,
  approve: true,
  force: true,
  'next-phase': true,
  'run-verify': true,
  slice: true,
  finish: true,
  specs: true,
  archived: true,
  help: true,
  version: true,
  'dry-run': true,
  uninstall: true,
  graph: true,
  packet: true,
  ci: true,
  strict: true,
  'skip-tests': true,
  all: true,
  bulk: true,
  'no-color': true,
  'prefer-binary': true,
  'global-only': true,
  'no-path': true,
  'no-sync-projects': true,
  'portable-launcher': true,
};

/** 所有合法顶层命令与别名的快速查找集合（供治理单测与参数校验使用） */
export function getAllValidCommandNames(): Set<string> {
  const names = new Set<string>(['help', 'version']);
  for (const spec of CLI_COMMAND_SPECS) {
    names.add(spec.name);
    for (const alias of spec.aliases ?? []) {
      names.add(alias);
    }
  }
  return names;
}

/** 所有合法 CLI 旗标的快速查找集合 */
export function getAllValidFlagNames(): Set<string> {
  const flags = new Set<string>(Object.keys(BOOLEAN_FLAGS));
  for (const spec of CLI_COMMAND_SPECS) {
    for (const f of spec.supportedFlags) {
      flags.add(f);
    }
  }
  return flags;
}

/**
 * 解析命令行参数数组为结构化命令、位置参数与旗标字典。
 */
export function parseArgs(argv: string[]): ParsedCliArgs {
  let command = '';
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  const knownFlags = getAllValidFlagNames();

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '-h') {
      flags.help = true;
      continue;
    }
    if (token === '-v') {
      flags.version = true;
      continue;
    }
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx);
        flags[key] = token.slice(eqIdx + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        const nextFlagMatch = next?.match(/^--([a-z][a-z0-9-]*)(?:=|$)/);
        const nextIsKnownCliFlag =
          next === '-h' ||
          next === '-v' ||
          Boolean(nextFlagMatch && knownFlags.has(nextFlagMatch[1]));
        if (BOOLEAN_FLAGS[key] || next === undefined || nextIsKnownCliFlag) {
          flags[key] = true;
        } else {
          flags[key] = next;
          i++;
        }
      }
    } else if (!command) {
      command = token;
    } else {
      positionals.push(token);
    }
  }

  return { command, positionals, flags };
}

export function getStringFlag(
  flags: Record<string, string | boolean>,
  name: string
): string | undefined {
  const val = flags[name];
  return typeof val === 'string' ? val : undefined;
}

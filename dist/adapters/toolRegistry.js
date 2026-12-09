/**
 * @file src/adapters/toolRegistry.ts
 * @description 对标 OpenSpec v2.3 的多 AI 编程助手统一注册表、项目工具自动探测器与原生斜杠命令格式生成器。
 *
 * 解决痛点（为什么之前插件适配远不如 OpenSpec 好用）：
 * 1. 之前仅支持 `claude / codex / cursor / copilot` 4 个宿主，缺失开发者日常高频使用的
 *    `omp (Oh My Pi)`、`codebuddy`、`trae`、`cline`、`roocode`、`devin (Windsurf)`、`kiro`、
 *    `gemini`、`continue`、`qwen`、`lingma`（通义灵码）、`qoder`、`opencode`、`dsh`（DeepSeek）、`kimi`、`hermes` 等工具。
 * 2. 不同 AI 工具加载命令与技能的语法截然不同：
 *    - Claude / CodeBuddy / Lingma / Qoder 支持 `commands/sdd/<id>.md` 命名空间斜杠命令（输入 `/sdd:propose`）；
 *    - Gemini CLI 需要 `.gemini/commands/sdd/<id>.toml` 原生 TOML 格式；
 *    - GitHub Copilot / Kiro 需要 `prompts/sdd-<id>.prompt.md`；
 *    - Continue 需要 `prompts/sdd-<id>.prompt`；
 *    - Cursor / OMP / Trae / Roo / OpenCode / Qwen 使用 `commands/sdd-<id>.md`（输入 `/sdd-propose`）；
 *    - Cline / Devin Desktop 使用 `workflows/sdd-<id>.md`；
 *    - Codex CLI 不支持命令文件，仅读取 `.agents/skills/sdd-<name>/SKILL.md`，且以 `$sdd-propose` 语法调用！
 * 3. 本模块将这些差异彻底标准化：既支持 `sdd init` 自动探测仓库已存在的工具目录，又能在初始化后直接打印出
 *    当前工具专属的复制即用指令提示。
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** 命令文件落盘格式类型 */
                               
                                                                   
                                                                   
                                                                   
                                                                        
                                                                     
                                                                    
                          // 仅使用 Skills（如 Codex $sdd-propose、Kimi /skill:sdd-propose、共享 .agents）

/** 单个 AI 编程工具的完整适配元数据描述 */
                             
                                             
             
                
               
                                                                      
                       
                                                      
                            
                                                 
                           
                 
                                   
                                                                             
                          
                                                     
                        
                                                                    
                        
 

/** 历史重命名或简写工具 ID 别名映射表（保证脚本与老命令 100% 兼容） */
export const TOOL_ID_ALIASES                         = {
  copilot: 'github-copilot',
  'github-copilot': 'github-copilot',
  omp: 'oh-my-pi',
  'oh-my-pi': 'oh-my-pi',
  windsurf: 'devin',
  roo: 'roocode',
  'claude-code': 'claude',
  'gemini-cli': 'gemini',
  'qwen-code': 'qwen',
  deepseek: 'dsh',
  universal: 'agents',
};

/**
 * 21 个主流 AI 编程工具官方目录与命令格式注册表（对齐 OpenSpec v2.3 规范）。
 */
export const AI_TOOL_REGISTRY                        = [
  {
    id: 'oh-my-pi',
    name: 'Oh My Pi (omp)',
    skillsRelDir: '.omp/skills',
    globalHomeSubdir: '.omp/skills',
    detectionPaths: ['.omp'],
    commandFormat: 'markdown-flat',
    commandsRelDir: '.omp/commands',
    invokeExample: '/sdd-propose <需求描述>  （或探索想法：/sdd-explore）',
  },
  {
    id: 'claude',
    name: 'Claude Code',
    skillsRelDir: '.claude/skills',
    globalHomeSubdir: '.claude/skills',
    detectionPaths: ['.claude', 'CLAUDE.md'],
    commandFormat: 'markdown-namespaced',
    commandsRelDir: '.claude/commands/sdd',
    invokeExample: '/sdd:propose <需求描述>  （或 /sdd-propose）',
    guidanceFile: 'CLAUDE.md',
  },
  {
    id: 'codex',
    name: 'OpenAI Codex',
    skillsRelDir: '.agents/skills',
    globalHomeSubdir: '.codex/skills',
    detectionPaths: ['.codex'],
    commandFormat: 'none',
    invokeExample: '$sdd-propose <需求描述>  （Codex 使用 $ 唤醒技能）',
    guidanceFile: 'AGENTS.md',
  },
  {
    id: 'cursor',
    name: 'Cursor',
    skillsRelDir: '.cursor/skills',
    detectionPaths: ['.cursor'],
    commandFormat: 'markdown-flat',
    commandsRelDir: '.cursor/commands',
    invokeExample: '/sdd-propose <需求描述>',
    guidanceFile: '.cursor/rules/sdd.mdc',
  },
  {
    id: 'github-copilot',
    name: 'GitHub Copilot',
    skillsRelDir: '.github/skills',
    globalHomeSubdir: '.copilot/skills',
    detectionPaths: [
      '.github/copilot-instructions.md',
      '.github/prompts',
      '.github/agents',
      '.github/skills',
    ],
    commandFormat: 'copilot-prompt',
    commandsRelDir: '.github/prompts',
    invokeExample: '/sdd-propose <需求描述>',
    guidanceFile: '.github/copilot-instructions.md',
  },
  {
    id: 'codebuddy',
    name: 'CodeBuddy',
    skillsRelDir: '.codebuddy/skills',
    detectionPaths: ['.codebuddy'],
    commandFormat: 'markdown-namespaced',
    commandsRelDir: '.codebuddy/commands/sdd',
    invokeExample: '/sdd:propose <需求描述>',
  },
  {
    id: 'trae',
    name: 'Trae',
    skillsRelDir: '.trae/skills',
    detectionPaths: ['.trae'],
    commandFormat: 'markdown-flat',
    commandsRelDir: '.trae/commands',
    invokeExample: '/sdd-propose <需求描述>',
  },
  {
    id: 'cline',
    name: 'Cline',
    skillsRelDir: '.cline/skills',
    detectionPaths: ['.cline', '.clinerules'],
    commandFormat: 'workflow-flat',
    commandsRelDir: '.clinerules/workflows',
    invokeExample: '/sdd-propose <需求描述>',
  },
  {
    id: 'roocode',
    name: 'Roo Code',
    skillsRelDir: '.roo/skills',
    detectionPaths: ['.roo'],
    commandFormat: 'markdown-flat',
    commandsRelDir: '.roo/commands',
    invokeExample: '/sdd-propose <需求描述>',
  },
  {
    id: 'devin',
    name: 'Devin Desktop / Windsurf',
    skillsRelDir: '.devin/skills',
    detectionPaths: ['.devin', '.windsurf'],
    commandFormat: 'workflow-flat',
    commandsRelDir: '.devin/workflows',
    invokeExample: '/sdd-propose <需求描述>',
  },
  {
    id: 'kiro',
    name: 'Kiro',
    skillsRelDir: '.kiro/skills',
    detectionPaths: ['.kiro'],
    commandFormat: 'copilot-prompt',
    commandsRelDir: '.kiro/prompts',
    invokeExample: '/sdd-propose <需求描述>',
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    skillsRelDir: '.gemini/skills',
    detectionPaths: ['.gemini'],
    commandFormat: 'gemini-toml',
    commandsRelDir: '.gemini/commands/sdd',
    invokeExample: '/sdd:propose <需求描述>',
  },
  {
    id: 'continue',
    name: 'Continue',
    skillsRelDir: '.continue/skills',
    detectionPaths: ['.continue'],
    commandFormat: 'continue-prompt',
    commandsRelDir: '.continue/prompts',
    invokeExample: '/sdd-propose <需求描述>',
  },
  {
    id: 'qwen',
    name: 'Qwen Code',
    skillsRelDir: '.qwen/skills',
    detectionPaths: ['.qwen'],
    commandFormat: 'markdown-flat',
    commandsRelDir: '.qwen/commands',
    invokeExample: '/sdd-propose <需求描述>',
  },
  {
    id: 'lingma',
    name: '通义灵码 (Lingma)',
    skillsRelDir: '.lingma/skills',
    detectionPaths: ['.lingma'],
    commandFormat: 'markdown-namespaced',
    commandsRelDir: '.lingma/commands/sdd',
    invokeExample: '/sdd:propose <需求描述>',
  },
  {
    id: 'qoder',
    name: 'Qoder',
    skillsRelDir: '.qoder/skills',
    detectionPaths: ['.qoder'],
    commandFormat: 'markdown-namespaced',
    commandsRelDir: '.qoder/commands/sdd',
    invokeExample: '/sdd:propose <需求描述>',
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    skillsRelDir: '.opencode/skills',
    detectionPaths: ['.opencode'],
    commandFormat: 'markdown-flat',
    commandsRelDir: '.opencode/commands',
    invokeExample: '/sdd-propose <需求描述>',
  },
  {
    id: 'dsh',
    name: 'DeepSeek Harness',
    skillsRelDir: '.dsh/skills',
    detectionPaths: ['.dsh'],
    commandFormat: 'none',
    invokeExample: '/sdd-propose <需求描述>',
  },
  {
    id: 'kimi',
    name: 'Kimi Code',
    skillsRelDir: '.kimi-code/skills',
    detectionPaths: ['.kimi-code', '.kimi'],
    commandFormat: 'none',
    invokeExample: '/skill:sdd-propose <需求描述>',
  },
  {
    id: 'hermes',
    name: 'Hermes / xLink Agent',
    skillsRelDir: '.hermes/skills',
    globalHomeSubdir: '.hermes/skills',
    detectionPaths: ['.hermes', 'HERMES.md'],
    commandFormat: 'none',
    invokeExample: '/sdd-propose <需求描述>',
  },
  {
    id: 'agents',
    name: 'Universal (.agents/skills)',
    skillsRelDir: '.agents/skills',
    globalHomeSubdir: '.agents/skills',
    detectionPaths: ['.agents/skills'],
    commandFormat: 'none',
    invokeExample: '/sdd-propose <需求描述>',
  },
];

/** 解析单个工具 ID（自动处理别名如 `copilot -> github-copilot`、`omp -> oh-my-pi`、`windsurf -> devin`） */
export function resolveToolSpec(rawId        )                         {
  const key = rawId.trim().toLowerCase();
  const canonical = TOOL_ID_ALIASES[key] ?? key;
  return AI_TOOL_REGISTRY.find((t) => t.id === canonical);
}

/**
 * 解析命令行传入的 `--tools` / `--hosts` 参数（支持 `all`、`none` 或逗号分隔列表）。
 */
export function parseRequestedTools(rawToolsFlag         )   
                                     
                      
                       
  {
  if (rawToolsFlag === undefined) {
    return { mode: 'auto', specs: [], unknownIds: [] };
  }
  const trimmed = rawToolsFlag.trim().toLowerCase();
  if (!trimmed || trimmed === 'none') {
    return { mode: 'none', specs: [], unknownIds: [] };
  }
  if (trimmed === 'all') {
    return { mode: 'explicit', specs: [...AI_TOOL_REGISTRY], unknownIds: [] };
  }

  const seen = new Set        ();
  const specs               = [];
  const unknownIds           = [];

  for (const part of rawToolsFlag.split(',')) {
    const token = part.trim();
    if (!token) continue;
    const spec = resolveToolSpec(token);
    if (!spec) {
      unknownIds.push(token);
      continue;
    }
    if (!seen.has(spec.id)) {
      seen.add(spec.id);
      specs.push(spec);
    }
  }

  return { mode: 'explicit', specs, unknownIds };
}

/**
 * 自动探测目标业务项目目录下已存在的 AI 编程工具配置目录（如 `.omp`、`.cursor`、`.claude`、`.codebuddy`、`.trae`）。
 * 注意：不把单独的 `CLAUDE.md` 或 `AGENTS.md` 作为新建目录依据，仅当隐藏工具目录已存在时自动挂载命令，保持空项目零外部文件污染！
 */
export function detectExistingProjectTools(projectRoot        )               {
  const detected               = [];
  for (const spec of AI_TOOL_REGISTRY) {
    if (spec.id === 'agents') continue;
    const hasDir = spec.detectionPaths.some(
      (p) => p.startsWith('.') && existsSync(join(projectRoot, p))
    );
    if (hasDir) {
      detected.push(spec);
    }
  }
  return detected;
}

/**
 * 将单条工作流动作（如 `id: "propose"`）按目标工具原生要求的扩展名与语法渲染为文件内容。
 */
export function renderToolCommandFile(
  tool            ,
  actionId        ,
  description        ,
  body        
)                                               {
  const yamlDesc = JSON.stringify(description);
  switch (tool.commandFormat) {
    case 'markdown-namespaced':
      return {
        fileName: `${actionId}.md`,
        content: `---\ndescription: ${yamlDesc}\n---\n\n${body}\n`,
      };
    case 'markdown-flat':
    case 'workflow-flat':
      return {
        fileName: `sdd-${actionId}.md`,
        content: `---\ndescription: ${yamlDesc}\n---\n\n${body}\n`,
      };
    case 'copilot-prompt':
      return {
        fileName: `sdd-${actionId}.prompt.md`,
        content: `---\nmode: agent\ndescription: ${yamlDesc}\n---\n\n${body}\n`,
      };
    case 'continue-prompt':
      return {
        fileName: `sdd-${actionId}.prompt`,
        content: `name: sdd-${actionId}\ndescription: ${yamlDesc}\n---\n${body}\n`,
      };
    case 'gemini-toml': {
      const escapedDesc = JSON.stringify(description);
      const safeBody = body.replace(/"""/g, '\\"\\"\\"');
      return {
        fileName: `${actionId}.toml`,
        content: `description = ${escapedDesc}\nprompt = """\n${safeBody}\n"""\n`,
      };
    }
    case 'none':
      return null;
  }
}

/**
 * 生成像 OpenSpec 一样直观的“各工具精确调用方式速查提示”。
 */
export function formatToolInvocationGuide(configuredTools              )           {
  if (configuredTools.length === 0) {
    return [
      '  💡 在 AI 助手对话框中直接输入以下任一技能开始开发：',
      '     • Claude / Cursor / OMP / Copilot / Trae 等：/sdd-propose <你要开发的功能>  （或先思考：/sdd-explore）',
      '     • OpenAI Codex：                             $sdd-propose <你要开发的功能>',
    ];
  }

  return [
    '  💡 已为您当前使用的 AI 助手生成专属命令，直接在聊天框输入即可启动：',
    ...configuredTools.map((t) => `     • ${t.name.padEnd(24, ' ')} ➔  ${t.invokeExample}`),
  ];
}

/**
 * @file src/core/schema.ts
 * @description SDD 轻量级导航内核（Lightweight Harness）的核心数据结构、类型契约与路径安全工具。
 *
 * 设计原则（严格遵循 AGENTS.md 与 designs/04-engineering-contracts.md）：
 * 1. 极简状态模型：state.json 仅保留阶段导航、审批门与单卡微循环必需的核心字段，绝不膨胀为重型状态机。
 * 2. 跨平台路径统一：Windows 反斜杠 `\` 与 POSIX 正斜杠 `/` 在入库和比对前统一归一化。
 * 3. 目录边界安全：所有外部传入的 changeId 必须经过白名单字符校验，杜绝 `../` 路径穿越写盘。
 */

import { createHash } from 'node:crypto';

/** 研发轨道类型：小改快车道（fast） | 标准功能流（standard） | 长任务分期流（epic） */
                                                     

/** SDD 宏观生命周期阶段枚举 */
                       
                     
            
               
               
            
             
               

/** 阶段、任务卡或微循环子步的执行状态 */
                                                               

/** 关键咽喉节点的人工确认门状态 */
                                                                               

/** Stage 4（implement）内部单张任务卡的三步微循环名称 */
                                                     

/** 支持生成项目级适配引导文件的 AI 宿主类型 */
                                                                 

/** 项目产物语言类型：简体中文（默认）或英文 */
                                              

/** 工作流安装裁剪档位：core（默认核心流式技能）| full（全量动作）| custom */
                                                     

/** 宿主适配物投递模式：仅技能 | 仅斜杠命令 | 双投递 */
                                                          

/** 无状态跨仓只读规格引用配置项（无需全局 Store 注册表或文件锁） */
                                
          
     
                                                                           
                 
                                             
                   
                      
                     
      

/** 支持挂载纯声明式 Agent 指令的生命周期钩子时点枚举（严禁配置自动执行 Shell 以防 Git Clone RCE） */
                                  
                          
                             
                           
                              
                         
                            
                          
                             
                           
                               

/** 纯声明式生命周期动作定义（仅含给 Agent 的文本规程，不含可执行 Shell 字段） */
                                     
                 
                       
                       
 

/** 生命周期触发绑定条目 */
                                      
                                                
                 
                           
 

/** 项目级纯声明式生命周期配置块 */
                                  
                                              
                                  
 

/** 解析后的待执行生命周期动作项 */
                                          
             
               
                           
                
                       
                       
 

/** 单张任务卡实测验证回执凭证（使用 LF 归一化 SHA-256，跨 Windows/Linux CI 一致） */
                                           
                     
                    
                   
                     
                                   
                                               
 

/** 统一结构化错误与可复制自愈修复建议（对齐 OpenSpec Diagnostic 契约） */
                                
                                         
               
                  
                  
                                
               
 

/**
 * 携带精确退出码（`1` 参数/运行时错误 | `2` 确认门或质量门禁软拦截）与自愈建议的标准异常类。
 */
export class SddCliError extends Error {
           code        ;
           exitCode       ;
           diagnostic               ;

  constructor(
    code        ,
    message        ,
    options                                                                                      = {}
  ) {
    super(message.startsWith(`${code}:`) ? message : `${code}: ${message}`);
    this.name = 'SddCliError';
    this.code = code;
    this.exitCode = options.exitCode ?? 1;
    this.diagnostic = {
      severity: options.severity ?? 'error',
      code,
      message: this.message,
      ...(options.target ? { target: options.target } : {}),
      ...(options.fix ? { fix: options.fix } : {}),
    };
  }
}

/**
 * 1. 项目级配置文件结构（对应 `.sdd/config.json`）
 * 用于记录默认轨道、产物语言、当前活动变更指针及项目级标准命令。
 */
                                   
                       
                      
                                      
                          
                                
             
                 
                      
                 
                  
    
                    
                                                                                        
                     
                                                       
                                                                    
                                                     
                        
                                         
                          
                                  
                                    
                            
                              
 

/**
 * 2. 单张原子任务卡在 `state.json` 中的映射结构
 * 注意：基础元数据由 CLI 自动从 `tasks/T*.md` 顶部的 YAML Frontmatter 同步，严禁 AI 手改 JSON。
 */
                                
                             
             
                                            
                
               
                
                                                      
               
                                   
                      
                                                                     
                            
                              
                       
                     
                    
                                                 
                      
                                           
                                           
                
                     
                                            
             
                     
                     
                       
    
 

/** 宏观阶段的执行状态与审批元数据 */
                                  
                     
                    
                      
 

/**
 * 3. 变更级唯一状态源（对应 `.sdd/changes/<changeId>/state.json`）
 */
                              
                       
                   
                
                   
                   
                                 
                      
                              
                                                                  
                         
                    
 

/**
 * 4. `sdd next` / `sdd advance` 返回的渐进式导航动作包（ActionPacket）
 * 核心作用：告诉宿主 AI 当前处于哪一步、只需读哪几个上下文切片、遵循哪份阶段专家规程。
 */
                               
           
                   
                   
                   
                                 
                      
               
               
                  
                                
                         
                      
                        
           
                                     
                 
                                                       
                                                        
    
                               
                             
                                              
                               
                           
                                 
                                                       
                         
                                                   
                              
                                                      
                       
                                  
                      
                                                   
                                       
                                                   
                                 
                                                
                          
                                       
                           
               
                 
                       
                                                      
                         
     
                                        
                              
                              
                                               
 

/**
 * 5. `sdd check` 软检核问题编码枚举
 */
                            
                      
                     
                          
                 
                         
                           
                      
                           
                       
                          
                       
                           
                          
                            
                          
                     
                        
                                
                              
                               

/** 单条检核告警或错误项 */
                             
                          
                       
                  
                
                     
 

/** `sdd check` 完整检核报告结构 */
                              
              
                   
                   
                              
                          
                            
                       
 

export const VALID_TRACKS                       = ['fast', 'standard', 'epic'];
export const VALID_STAGES                       = [
  'explore_clarify',
  'design',
  'decompose',
  'implement',
  'verify',
  'archive',
  'archived',
];
export const VALID_HOSTS                      = ['claude', 'codex', 'cursor', 'copilot'];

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
const SYSTEM_EXEMPT_FILES                       = {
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
export function normalizeRelPath(rawPath        )         {
  return rawPath
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/\/+/g, '/');
}

/**
 * 判断归一化后的相对路径是否属于 SDD 或宿主引导配置等免检系统文件（Rule 6.2.1）。
 */
export function isExemptSystemFile(relPath        )          {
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
export function matchesWriteScope(relFilePath        , scopeEntry        )          {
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
export function assertValidChangeId(rawId        )         {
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
export function slugifyChangeId(input        )         {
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
function hashString(str        )         {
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
  projectName        ,
  defaultTrack            = 'standard',
  hosts             = ['claude', 'codex']
)                   {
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
  changeId        ,
  title        ,
  track            = 'standard',
  nowIso         = new Date().toISOString()
)              {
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
export function isValidChangeState(obj         )                     {
  if (!obj || typeof obj !== 'object') return false;
  const candidate = obj                           ;
  return (
    candidate.schemaVersion === '1.0' &&
    typeof candidate.changeId === 'string' &&
    VALID_TRACKS.includes(candidate.track             ) &&
    VALID_STAGES.includes(candidate.stage             ) &&
    Array.isArray(candidate.tasks) &&
    typeof candidate.stages === 'object' &&
    candidate.stages !== null
  );
}

/**
 * 提取作用域模式的基础目录或文件前缀（剥离尾部通配符 `*` / `**`），用于零依赖双向作用域交集判定。
 */
function extractScopeBasePrefix(scopeEntry        )         {
  const norm = normalizeRelPath(scopeEntry);
  const starIdx = norm.indexOf('*');
  const base = starIdx === -1 ? norm : norm.slice(0, starIdx);
  return base.replace(/\/+$/, '');
}

/**
 * 零外部依赖判定两个路径/Glob 作用域（如 `src/auth/**` 与 `src/auth/login.ts` 或 `src/`）是否存在交集重叠。
 * 供“跨变更并行冲突雷达”与“历史死路按卡作用域自动召回”共用。
 */
export function scopesOverlap(scopeA        , scopeB        )          {
  const a = normalizeRelPath(scopeA);
  const b = normalizeRelPath(scopeB);
  if (!a || !b) return false;
  if (a === b || a === '*' || a === '**' || b === '*' || b === '**') return true;
  if (matchesWriteScope(a, b) || matchesWriteScope(b, a)) return true;

  const baseA = extractScopeBasePrefix(a);
  const baseB = extractScopeBasePrefix(b);
  if (!baseA || !baseB) return true;
  if (baseA === baseB) return true;

  const aHasWildOrDir = a.includes('*') || a.endsWith('/') || !/\.[a-z0-9]+$/i.test(baseA);
  const bHasWildOrDir = b.includes('*') || b.endsWith('/') || !/\.[a-z0-9]+$/i.test(baseB);

  if (aHasWildOrDir && baseB.startsWith(`${baseA}/`)) return true;
  if (bHasWildOrDir && baseA.startsWith(`${baseB}/`)) return true;
  return false;
}

/**
 * 计算跨操作系统一致的文件内容 SHA-256 摘要：
 * - 若前 8KB 包含 `\0` 字节则视为二进制文件，直接对原始字节哈希；
 * - 否则视为 UTF-8 文本文件，剥离 BOM 并将 `\r\n` 归一化为 `\n` 后哈希，
 *   彻底消除 Windows CRLF 开发机与 Linux LF CI 流水线之间的哈希漂移。
 */
export function computeNormalizedSha256(rawBuffer        )         {
  const probeLen = Math.min(rawBuffer.length, 8192);
  let isBinary = false;
  for (let i = 0; i < probeLen; i++) {
    if (rawBuffer[i] === 0) {
      isBinary = true;
      break;
    }
  }
  if (isBinary) {
    return createHash('sha256').update(rawBuffer).digest('hex');
  }
  const normalizedText = rawBuffer
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n');
  return createHash('sha256').update(normalizedText, 'utf8').digest('hex');
}

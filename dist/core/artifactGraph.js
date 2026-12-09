/**
 * @file src/core/artifactGraph.ts
 * @description 吸收自 OpenSpec `src/core/artifact-graph/{graph,state,instruction-loader}.ts` 的
 *              声明式工作流 Schema 与 Kahn 拓扑依赖图引擎（Artifact Dependency Graph Engine）。
 *
 * 为什么要从硬编码 `switch-case` 升级为声明式 Artifact Graph 内核？
 * 1. 数据驱动而非硬编码：规划阶段有哪些产物、谁依赖谁、生成什么路径、哪项可按条件跳过（如纯重构 `skipSpecs` 或简单改动免设计），
 *    全部由 `WorkflowSchema` 描述，支持项目在 `.sdd/schemas/<name>/schema.json` 自定义团队专属研发流水线！
 * 2. 磁盘事实优先（Truth on Disk）：产物是否就绪不仅看状态枚举，更直接核验磁盘文件是否真实存在且已替换模板占位符，
 *    并按 Schema 声明顺序（而非字母序）打破同级并列依赖（采用 Kahn 拓扑排序算法），保证解锁顺序 100% 符合直觉。
 * 3. 精准单产物指令编译器（`compileArtifactInstructions` & `compileApplyInstructions`）：
 *    完全对齐 OpenSpec `status --json` 与 `instructions <artifact|apply> --json` 契约，AI 每次只拉取当前待写产物的
 *    上下文、项目规则（`rules`）、上游已完成依赖路径与输出模板，彻底告别大包大揽塞爆上下文。
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  normalizeRelPath,
                        
                               
                 
} from './schema.js';
import { getLifecycleHooksForStage, resolveLifecycleHookActions } from './lifecycle.js';
import { recallScopeMatchedDeadEnds } from './memory.js';
import { scanAndSyncTaskCards } from './frontmatter.js';
import {
  detectParallelChangeConflicts,
  listLivingSpecs,
  renderDeltaSpecTemplate,
  resolveCrossRepoReferences,
} from './specs.js';
import { computeDesignContextSlice } from './slicer.js';
import {
  parseTrackedTasksFromMarkdown,
                           
} from './taskTracker.js';
import {
  getArtifactLanguage,
  getChangeDir,
  getConfigPath,
  getDigestPath,
  getProjectContextPath,
  getSddRoot,
  readChangeState,
  readProjectConfig,
  renderDesignTemplate,
  renderExploreAndReqTemplate,
  renderSummaryTemplate,
  renderTasksIndexTemplate,
  renderVerifyReportTemplate,
} from './workspace.js';

/** 单个工作流产物节点定义（对齐 OpenSpec `Artifact` Schema） */
                                      
                                                                        
             
                                        
                                        
                                                                               
                    
               
                      
                       
                     
                          
                     
                     
                      
 

/** 完整声明式工作流 Schema 定义 */
                                 
               
                  
                      
                                   
          
                                      
                       
                    
                   
                        
    
 

/** 单个产物的实时依赖图状态（对齐 OpenSpec `ArtifactStatus`） */
                                      
             
                     
                          
                                                   
                     
                         
                    
 

/** `sdd status --json` 输出的全景图状态报告 */
                                          
           
                   
                
                     
                
                   
                         
                    
                              
                          
                                   
                               
                                                                        
                              
 

/** `sdd instructions <artifactId> --json` 返回的单产物精准指令包 */
                                               
           
                   
                     
                     
                     
                             
                                
                      
                      
                          
                   
                        
                   
                       
               
                  
                 
                        
                      
     
                    
                    
 

/** `sdd instructions apply --json` 返回的执行阶段完整机器契约 */
                                            
           
                   
                     
                                          
                                  
                                                                   
                   
               
                  
                    
                         
                      
                                
           
                                           
                                         
                         
                   
                                 
                           
               
                 
                       
                                                      
                         
     
                                               
                      
 

/**
 * 内置默认旗舰工作流 Schema（融合 OpenSpec `proposal -> specs -> design -> tasks` 增量规格流与 SDD 原子任务卡验证流）。
 */
export function getBuiltInSchemas(language                   = 'zh-CN')                                 {
  const isZh = language === 'zh-CN';
  const sddStandard                 = {
    name: 'sdd-spec-driven',
    version: 1,
    description: isZh
      ? '融合活体规格增量（Delta Specs）与原子任务卡防越界微循环的标准工作流'
      : 'Spec-driven workflow combining living delta specs with atomic task-card guardrails',
    artifacts: [
      {
        id: 'proposal',
        stage: 'explore_clarify',
        generates: '01-explore-and-req.md',
        description: isZh
          ? '存量两跳调用链探索、澄清决策与量化需求场景 [REQ-01..N]'
          : 'Codebase call-chain exploration, clarified decisions, and [REQ-01..N] scenarios',
        requires: [],
        instruction: isZh
          ? '扫描存量入口与上下游影响面，查看 .sdd/specs/ 已有领域规格，严格区分“用户已确认决定”与“待确认建议”，输出可断言的 [REQ-01..N] 场景。严禁在此步修改任何业务代码。'
          : 'Explore 2-hop call chains and .sdd/specs/, separate confirmed decisions from proposed defaults, and define testable [REQ-01..N] scenarios.',
      },
      {
        id: 'specs',
        stage: 'explore_clarify',
        generates: 'specs/**/spec.md',
        description: isZh
          ? '面向系统外部可观测行为的领域增量规格（ADDED / MODIFIED / REMOVED / RENAMED）'
          : 'Capability behavior delta specifications (ADDED / MODIFIED / REMOVED / RENAMED)',
        requires: ['proposal'],
        optional: true,
        instruction: isZh
          ? '按领域创建 specs/<domain>/spec.md，仅描述外部可观测行为（使用“应当/必须”或 SHALL/MUST），每个需求至少包含一个 #### 场景（含 当/则 或 WHEN/THEN）。纯内部重构无需改行为规格时可跳过。'
          : 'Create specs/<domain>/spec.md describing observable behavior using SHALL/MUST and #### Scenario blocks with WHEN/THEN.',
      },
      {
        id: 'design',
        stage: 'design',
        generates: '02-design.md',
        description: isZh
          ? '架构红线、向后兼容数据模型、精确接口签名与前端五态交互契约'
          : 'Global invariants, backward-compatible schemas, API signatures, and 5-state UI matrix',
        requires: ['proposal'],
        instruction: isZh
          ? '第 1 节集中声明跨卡全局架构红线（切片器将永久置顶）；standard 轨道控制在 120 行内仅写增量契约，存量改造遵守 Expand-Contract 向后兼容与可测接缝抽取；新建页面附 ui-prototype.svg。'
          : 'Pin global invariants in Section 1; keep standard designs concise (<=120 lines delta-only) and backward-compatible.',
      },
      {
        id: 'tasks',
        stage: 'decompose',
        generates: 'tasks/T*.md',
        description: isZh
          ? '带 writeScope、秒级 verifyCmd 的独立原子任务卡及 03-tasks.md 追踪复选框'
          : 'Atomic task cards with writeScope, fast targeted verifyCmd, and 03-tasks.md checkboxes',
        requires: ['design'],
        instruction: isZh
          ? '将实现拆解为 tasks/T01-*.md（含 YAML Frontmatter: id, phase, title, writeScope, verifyCmd, designSections），并在 03-tasks.md 中生成对应的 `- [ ] T01 ...` 追踪复选框与 RTM 矩阵。'
          : 'Create atomic tasks/T01-*.md cards with YAML frontmatter and `- [ ] T01 ...` checkboxes in 03-tasks.md.',
      },
      {
        id: 'verify',
        stage: 'verify',
        generates: '04-verify-report.md',
        description: isZh
          ? '隔离数据源沙箱实证与完整性/正确性/一致性三维验收计分卡'
          : 'Isolated sandbox probe and Completeness/Correctness/Coherence verification report',
        requires: ['tasks'],
        instruction: isZh
          ? '在确保临时库/测试环境隔离的前提下运行回归与真实探测；对 ADDED/MODIFIED 验证代码与测试覆盖，对 REMOVED 反向核实旧行为已彻底移除，输出 CRITICAL/WARNING/SUGGESTION 计分报告。'
          : 'Run isolated live probes and score Completeness, Correctness (inverting check for REMOVED), and Coherence.',
      },
      {
        id: 'summary',
        stage: 'archive',
        generates: '05-summary.md',
        description: isZh
          ? '变更交付总结与跨变更避坑经验沉淀'
          : 'Archive delivery summary and institutional memory promotion',
        requires: ['verify'],
        instruction: isZh
          ? '编写三节交付总结，将通用决策与 Dead-ends 去重合入 .sdd/project-context.md，随后运行 sdd archive 自动合并增量规格并迁入 changes/archive/。'
          : 'Write 3-section summary, promote reusable dead-ends to project-context.md, and run sdd archive.',
      },
    ],
    apply: {
      requires: ['proposal', 'design', 'tasks'],
      tracks: '03-tasks.md',
      instruction: isZh
        ? '按当前激活原子任务卡在允许 writeScope 内实施最小侵入编码与真测试，每完成一张卡运行 `sdd done --run-verify` 一键验证、勾选复选框并锁定文件 sha256 快照。'
        : 'Implement one active task card at a time within writeScope and run `sdd done --run-verify` to verify, check off, and lock file snapshots.',
    },
  };

  const fastSchema                 = {
    name: 'sdd-fast',
    version: 1,
    description: isZh
      ? '≤3 个文件的轻量 Bug 修复与微调快车道（免设计文档直达单卡验证）'
      : 'Fast-track workflow for <=3-file bugfixes and small tweaks',
    artifacts: [
      sddStandard.artifacts[0],
      {
        ...sddStandard.artifacts[3],
        requires: ['proposal'],
      },
      sddStandard.artifacts[4],
      sddStandard.artifacts[5],
    ],
    apply: {
      requires: ['proposal'],
      tracks: '03-tasks.md',
      instruction: sddStandard.apply.instruction,
    },
  };

  return {
    'sdd-spec-driven': sddStandard,
    'sdd-fast': fastSchema,
  };
}

/**
 * 解析并加载指定名称的工作流 Schema（优先读取项目自定义 `.sdd/schemas/<name>/schema.json`，回退内置 Schema）。
 */
export function resolveWorkflowSchema(
  projectRoot        ,
  schemaName         
)                 {
  const lang = existsSync(getConfigPath(projectRoot))
    ? getArtifactLanguage(projectRoot)
    : 'zh-CN';
  const builtIns = getBuiltInSchemas(lang);
  const targetName = schemaName || 'sdd-spec-driven';

  const customPath = join(getSddRoot(projectRoot), 'schemas', targetName, 'schema.json');
  if (existsSync(customPath)) {
    const parsed = JSON.parse(readFileSync(customPath, 'utf8'))                  ;
    if (parsed && parsed.name && Array.isArray(parsed.artifacts)) {
      return parsed;
    }
  }

  return builtIns[targetName] ?? builtIns['sdd-spec-driven'];
}

/** 列出当前项目可用的全部工作流 Schema */
export function listAvailableSchemas(projectRoot        )         
               
                      
                      
                                
   {
  const lang = existsSync(getConfigPath(projectRoot))
    ? getArtifactLanguage(projectRoot)
    : 'zh-CN';
  const builtIns = Object.values(getBuiltInSchemas(lang)).map((s) => ({
    name: s.name,
    description: s.description,
    artifacts: s.artifacts.map((a) => a.id),
    source: 'builtin'         ,
  }));

  const customRoot = join(getSddRoot(projectRoot), 'schemas');
  if (!existsSync(customRoot)) return builtIns;

  const customList                  = [];
  for (const entry of readdirSync(customRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const f = join(customRoot, entry.name, 'schema.json');
    if (!existsSync(f)) continue;
    try {
      const parsed = JSON.parse(readFileSync(f, 'utf8'))                  ;
      if (parsed && Array.isArray(parsed.artifacts)) {
        customList.push({
          name: parsed.name || entry.name,
          description: parsed.description || '',
          artifacts: parsed.artifacts.map((a) => a.id),
          source: 'project',
        });
      }
    } catch {
      // 忽略损坏的自定义 schema
    }
  }
  return [...customList, ...builtIns];
}

/**
 * 声明式产物依赖有向无环图（Kahn 拓扑排序 + 声明序平局决胜，直接复刻 OpenSpec `ArtifactGraph` 精髓）。
 */
export class ArtifactGraph {
                   artifacts                                  ;
                   declarationOrder                     ;
           schema                ;

  constructor(schema                ) {
    this.schema = schema;
    this.artifacts = new Map(schema.artifacts.map((a) => [a.id, a]));
    this.declarationOrder = new Map(schema.artifacts.map((a, idx) => [a.id, idx]));
  }

          compareDecl(a        , b        )         {
    return (
      (this.declarationOrder.get(a) ?? Number.MAX_SAFE_INTEGER) -
      (this.declarationOrder.get(b) ?? Number.MAX_SAFE_INTEGER)
    );
  }

  getArtifact(id        )                                  {
    return this.artifacts.get(id);
  }

  getAllArtifacts()                        {
    return Array.from(this.artifacts.values());
  }

  /** 使用 Kahn 算法计算严格遵循依赖关系与声明顺序的构建序列 */
  getBuildOrder()           {
    const inDegree = new Map                ();
    const dependents = new Map                  ();

    for (const art of this.artifacts.values()) {
      inDegree.set(art.id, art.requires.length);
      dependents.set(art.id, []);
    }
    for (const art of this.artifacts.values()) {
      for (const req of art.requires) {
        dependents.get(req)?.push(art.id);
      }
    }

    const queue = [...this.artifacts.keys()]
      .filter((id) => (inDegree.get(id) ?? 0) === 0)
      .sort((a, b) => this.compareDecl(a, b));

    const order           = [];
    while (queue.length > 0) {
      const current = queue.shift() ;
      order.push(current);
      for (const dep of dependents.get(current) ?? []) {
        const nextDeg = (inDegree.get(dep) ?? 1) - 1;
        inDegree.set(dep, nextDeg);
        if (nextDeg === 0) {
          queue.push(dep);
        }
      }
      queue.sort((a, b) => this.compareDecl(a, b));
    }
    return order;
  }

  /** 计算所有前置依赖均已满足、当前立即可创建的产物 ID 列表 */
  getReadyArtifacts(satisfied                     )           {
    const ready           = [];
    for (const art of this.artifacts.values()) {
      if (satisfied.has(art.id)) continue;
      if (art.requires.every((r) => satisfied.has(r))) {
        ready.push(art.id);
      }
    }
    return ready.sort((a, b) => this.compareDecl(a, b));
  }

  /** 计算完成 `artifactId` 后会直接解锁哪些下游产物 */
  getUnlockedBy(artifactId        , satisfied                     )           {
    const nextSatisfied = new Set(satisfied);
    nextSatisfied.add(artifactId);
    const unlocked           = [];
    for (const art of this.artifacts.values()) {
      if (nextSatisfied.has(art.id)) continue;
      if (
        art.requires.includes(artifactId) &&
        art.requires.every((r) => nextSatisfied.has(r))
      ) {
        unlocked.push(art.id);
      }
    }
    return unlocked.sort((a, b) => this.compareDecl(a, b));
  }

  /** 求给定目标产物集合的传递依赖闭包（确保不会只建了末端 tasks 而漏建上游依赖） */
  getTransitiveRequiredSet(targetIds                   )           {
    const visited = new Set        ();
    const visit = (id        )       => {
      if (visited.has(id)) return;
      const art = this.artifacts.get(id);
      if (!art) return;
      for (const req of art.requires) visit(req);
      visited.add(id);
    };
    for (const t of targetIds) visit(t);
    return Array.from(visited).sort((a, b) => this.compareDecl(a, b));
  }
}

/**
 * 探测某个产物的生成路径模式在 `changeDir` 下已存在的真实且非未填占位符的文件列表。
 */
function resolveExistingArtifactFiles(changeDir        , generatesPattern        )           {
  if (generatesPattern === 'specs/**/spec.md') {
    const specsRoot = join(changeDir, 'specs');
    if (!existsSync(specsRoot)) return [];
    const hits           = [];
    const walk = (dir        )       => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const abs = join(dir, e.name);
        if (e.isDirectory()) walk(abs);
        else if (e.isFile() && e.name.toLowerCase() === 'spec.md') {
          const rel = normalizeRelPath(relative(changeDir, abs));
          if (isSubstantiveMarkdown(abs)) hits.push(rel);
        }
      }
    };
    walk(specsRoot);
    return hits.sort();
  }

  if (generatesPattern === 'tasks/T*.md') {
    const tasksDir = join(changeDir, 'tasks');
    if (!existsSync(tasksDir)) return [];
    return readdirSync(tasksDir)
      .filter((f) => /^T\d+.*\.md$/i.test(f) && isSubstantiveMarkdown(join(tasksDir, f)))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .map((f) => `tasks/${f}`);
  }

  const singleAbs = join(changeDir, generatesPattern);
  if (existsSync(singleAbs) && isSubstantiveMarkdown(singleAbs)) {
    return [normalizeRelPath(generatesPattern)];
  }
  return [];
}

/** 判断 Markdown 文件是否已填写真实内容（而非刚生成的空骨架占位符） */
function isSubstantiveMarkdown(absPath        )          {
  const text = readFileSync(absPath, 'utf8').trim();
  if (!text) return false;
  if (
    /^-\s*\.\.\.\s*$/m.test(text) ||
    /^\|(?:\s*\.\.\.\s*\|)+$/m.test(text) ||
    /\bGiven\s+\.\.\.\s+When\s+\.\.\.\s+Then\s+\.\.\./i.test(text) ||
    /给定\s*\.\.\.\s*[，,]\s*当\s*\.\.\.\s*[，,]\s*则\s*\.\.\./.test(text) ||
    /<简明需求名称>|<Requirement Name>/.test(text)
  ) {
    return false;
  }
  return true;
}

/**
 * 计算指定变更在声明式依赖图上的完整实时进度快照（驱动 `sdd status`）。
 */
export function computeChangeGraphStatus(
  projectRoot        ,
  changeId         
)                          {
  const state = readChangeState(projectRoot, changeId);
  const changeDir = getChangeDir(projectRoot, state.changeId);
  const schemaName = state.track === 'fast' ? 'sdd-fast' : 'sdd-spec-driven';
  const schema = resolveWorkflowSchema(projectRoot, schemaName);
  const graph = new ArtifactGraph(schema);

  const doneSet = new Set        ();
  const skippedSet = new Set        ();
  const existingMap = new Map                  ();

  for (const art of graph.getAllArtifacts()) {
    const files = resolveExistingArtifactFiles(changeDir, art.generates);
    existingMap.set(art.id, files);

    const stageState = state.stages[art.stage]?.status;
    if (stageState === 'skipped') {
      skippedSet.add(art.id);
    } else if (files.length > 0 || stageState === 'done') {
      doneSet.add(art.id);
    } else if (art.optional && state.stage !== 'explore_clarify') {
      // 可选产物（如纯重构未写 delta specs）在进入后续阶段后视为合法豁免，不阻塞下游
      skippedSet.add(art.id);
    }
  }

  const satisfied = new Set        ([...doneSet, ...skippedSet]);
  const readyList = graph.getReadyArtifacts(satisfied);
  const readySet = new Set(readyList);

  const buildOrder = graph.getBuildOrder();
  const artifacts                        = buildOrder.map((id) => {
    const art = graph.getArtifact(id) ;
    let status                                = 'blocked';
    let missingDeps                      ;

    if (doneSet.has(id)) {
      status = 'done';
    } else if (skippedSet.has(id)) {
      status = 'skipped';
    } else if (readySet.has(id)) {
      status = 'ready';
    } else {
      status = 'blocked';
      missingDeps = art.requires.filter((r) => !satisfied.has(r));
    }

    return {
      id: art.id,
      outputPath: art.generates,
      existingFiles: existingMap.get(id) ?? [],
      status,
      requires: art.requires,
      ...(missingDeps && missingDeps.length > 0 ? { missingDeps } : {}),
      unlocks: graph.getUnlockedBy(id, satisfied),
    };
  });

  const requiredForApply = graph.getTransitiveRequiredSet(schema.apply.requires);
  const isPlanningComplete = requiredForApply.every((id) => satisfied.has(id));

  const syncedCards = scanAndSyncTaskCards(changeDir, state.tasks).tasks;
  const totalTasks = syncedCards.length;
  const completedTasks = syncedCards.filter((t) => t.status === 'done').length;

  const conflicts =
    state.stage !== 'archived'
      ? detectParallelChangeConflicts(projectRoot, state.changeId).map((c) => c.detail)
      : [];

  return {
    ok: true,
    changeId: state.changeId,
    title: state.title,
    schemaName: schema.name,
    track: state.track,
    stage: state.stage,
    approvalStatus: state.approvalStatus,
    changeDir: normalizeRelPath(`.sdd/changes/${state.changeId}`),
    isPlanningComplete,
    applyRequires: requiredForApply,
    artifacts,
    nextReadyArtifacts: readyList,
    taskProgress: {
      completed: completedTasks,
      total: totalTasks,
      remaining: Math.max(0, totalTasks - completedTasks),
    },
    ...(conflicts.length > 0 ? { conflictWarnings: conflicts } : {}),
  };
}

/**
 * 编译单个产物的精确创作指令包（驱动 `sdd instructions <artifactId> --json`，直接对标 OpenSpec `instruction-loader.ts`）。
 */
export function compileArtifactInstructions(
  projectRoot        ,
  artifactId        ,
  changeId         
)                               {
  const statusReport = computeChangeGraphStatus(projectRoot, changeId);
  const schema = resolveWorkflowSchema(projectRoot, statusReport.schemaName);
  const graph = new ArtifactGraph(schema);
  const art = graph.getArtifact(artifactId);

  if (!art) {
    throw new Error(
      `UNKNOWN_ARTIFACT: Schema "${schema.name}" 中不存在产物 "${artifactId}"（可用: ${schema.artifacts.map((a) => a.id).join(', ')}）。`
    );
  }

  const language = getArtifactLanguage(projectRoot);
  const cfg = readProjectConfig(projectRoot);
  const projCtxPath = getProjectContextPath(projectRoot);
  const projectContext = existsSync(projCtxPath)
    ? readFileSync(projCtxPath, 'utf8').trim()
    : undefined;
  const rules = cfg.rules?.[art.stage];

  const artStatus = statusReport.artifacts.find((a) => a.id === artifactId) ;
  const statusById = new Map(statusReport.artifacts.map((a) => [a.id, a]));

  let template = '';
  if (artifactId === 'proposal') {
    template = renderExploreAndReqTemplate(statusReport.title, cfg.defaultTrack, language);
  } else if (artifactId === 'specs') {
    template = renderDeltaSpecTemplate(statusReport.changeId, language);
  } else if (artifactId === 'design') {
    template = renderDesignTemplate(statusReport.title, language);
  } else if (artifactId === 'tasks') {
    template = renderTasksIndexTemplate(statusReport.title, language);
  } else if (artifactId === 'verify') {
    template = renderVerifyReportTemplate(statusReport.title, language);
  } else if (artifactId === 'summary') {
    template = renderSummaryTemplate(statusReport.title, language);
  }

  return {
    ok: true,
    changeId: statusReport.changeId,
    schemaName: schema.name,
    artifactId: art.id,
    outputPath: art.generates,
    resolvedOutputPath: `${statusReport.changeDir}/${art.generates}`,
    existingOutputPaths: artStatus.existingFiles.map((f) => `${statusReport.changeDir}/${f}`),
    description: art.description,
    instruction: art.instruction,
    ...(projectContext ? { projectContext } : {}),
    ...(rules && rules.length > 0 ? { rules } : {}),
    livingSpecs: listLivingSpecs(projectRoot).map((s) => s.file),
    template,
    dependencies: art.requires.map((reqId) => {
      const depDef = graph.getArtifact(reqId) ;
      const depStatus = statusById.get(reqId);
      return {
        id: reqId,
        done: depStatus?.status === 'done' || depStatus?.status === 'skipped',
        path: `${statusReport.changeDir}/${depDef.generates}`,
        description: depDef.description,
        ...(depStatus?.status === 'skipped' ? { skipped: true } : {}),
      };
    }),
    unlocks: artStatus.unlocks,
    ...(artStatus.status === 'skipped' ? { skipped: true } : {}),
  };
}

/**
 * 编译代码实现阶段（Apply）的全套精准执行指令与复选框定位契约（驱动 `sdd instructions apply --json`）。
 */
export function compileApplyInstructions(
  projectRoot        ,
  changeId         
)                            {
  const state = readChangeState(projectRoot, changeId);
  const statusReport = computeChangeGraphStatus(projectRoot, state.changeId);
  const schema = resolveWorkflowSchema(projectRoot, statusReport.schemaName);
  const changeDir = getChangeDir(projectRoot, state.changeId);
  const cfg = readProjectConfig(projectRoot);

  const missingPrereqs = statusReport.applyRequires.filter((reqId) => {
    const s = statusReport.artifacts.find((a) => a.id === reqId)?.status;
    return s !== 'done' && s !== 'skipped';
  });

  const contextFiles                           = {};
  for (const art of statusReport.artifacts) {
    if (art.existingFiles.length > 0) {
      contextFiles[art.id] = art.existingFiles.map((f) => `${statusReport.changeDir}/${f}`);
    }
  }

  const tasksMdPath = join(changeDir, schema.apply.tracks);
  const tasksMdRel = `${statusReport.changeDir}/${schema.apply.tracks}`;
  const trackedCheckboxes = existsSync(tasksMdPath)
    ? parseTrackedTasksFromMarkdown(readFileSync(tasksMdPath, 'utf8'), tasksMdRel).items
    : [];

  const synced = scanAndSyncTaskCards(changeDir, state.tasks).tasks;
  const total = synced.length > 0 ? synced.length : trackedCheckboxes.length;
  const complete =
    synced.length > 0
      ? synced.filter((t) => t.status === 'done').length
      : trackedCheckboxes.filter((c) => c.done).length;
  const remaining = Math.max(0, total - complete);

  const pendingCard =
    synced.find(
      (t) =>
        t.id === state.activeTaskId &&
        t.phase === state.activePhase &&
        t.status !== 'done' &&
        t.status !== 'skipped'
    ) ??
    synced.find(
      (t) => t.phase === state.activePhase && t.status !== 'done' && t.status !== 'skipped'
    ) ??
    null;

  let contextSelectors                      ;
  const designPath = join(changeDir, '02-design.md');
  if (pendingCard && existsSync(designPath)) {
    const cardAbs = join(changeDir, pendingCard.file);
    if (existsSync(cardAbs)) {
      const slice = computeDesignContextSlice(
        readFileSync(designPath, 'utf8'),
        `${statusReport.changeDir}/02-design.md`,
        readFileSync(cardAbs, 'utf8'),
        pendingCard.designSections
      );
      if (slice.sliced) contextSelectors = slice.selectors;
    }
  }

  const digestPath = getDigestPath(projectRoot, state.changeId);
  const digestSummary = existsSync(digestPath)
    ? readFileSync(digestPath, 'utf8').trim()
    : undefined;

  const inExecutableStage =
    state.stage === 'implement' ||
    state.stage === 'verify' ||
    state.stage === 'archive' ||
    state.stage === 'archived';
  let applyState                                     = 'ready';
  if (missingPrereqs.length > 0 || synced.length === 0 || !inExecutableStage) {
    applyState = 'blocked';
  } else if (total > 0 && remaining === 0) {
    applyState = 'all_done';
  }

  const scopeWarnings = pendingCard
    ? recallScopeMatchedDeadEnds(projectRoot, state.changeId, pendingCard.writeScope)
    : [];
  const refs = resolveCrossRepoReferences(projectRoot, cfg.references).map((r) => ({
    id: r.id,
    path: r.path,
    available: r.available,
    specs: r.specs,
    fetchExample: r.fetchExample,
  }));
  const lc = resolveLifecycleHookActions(
    cfg.lifecycle,
    getLifecycleHooksForStage('implement')
  ).actions;

  return {
    ok: true,
    changeId: state.changeId,
    schemaName: schema.name,
    state: applyState,
    ...(missingPrereqs.length > 0 ? { missingPrerequisites: missingPrereqs } : {}),
    progress: { total, complete, remaining },
    activeTaskCard: pendingCard
      ? {
          id: pendingCard.id,
          title: pendingCard.title,
          subStep:
            pendingCard.subSteps.code !== 'done'
              ? 'code'
              : pendingCard.subSteps.test !== 'done'
                ? 'test'
                : 'review',
          writeScope: pendingCard.writeScope,
          verifyCmd: pendingCard.verifyCmd,
          ...(contextSelectors ? { contextSelectors } : {}),
        }
      : null,
    trackedCheckboxes,
    contextFiles,
    ...(digestSummary ? { digestSummary } : {}),
    ...(cfg.rules?.implement ? { rules: cfg.rules.implement } : {}),
    ...(scopeWarnings.length > 0 ? { activeScopeWarnings: scopeWarnings } : {}),
    ...(refs.length > 0 ? { referencedRepos: refs } : {}),
    ...(lc.length > 0 ? { lifecycleActions: lc } : {}),
    instruction:
      applyState === 'blocked'
        ? `缺少进入编码所需的前置产物 (${missingPrereqs.join(', ')})，请先运行 \`sdd instructions ${missingPrereqs[0]}\` 完成规划。`
        : applyState === 'all_done'
          ? '所有追踪任务已完成！建议运行 `/sdd-verify` 进行沙箱验收或运行 `sdd archive` 合并活体规格并归档。'
          : schema.apply.instruction,
  };
}

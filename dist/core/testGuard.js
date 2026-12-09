/**
 * @file src/core/testGuard.ts
 * @description 零误杀校准版多语言反假测静态守卫（TestGuard）与跨操作系统 LF 归一化最新持有者实测回执引擎。
 *
 * 落实 AI Harness 专家评审修正项（`CAP-009`）：
 * 1. 修复正则字面量单引号词法 Bug：识别 JS/TS 正则字面量 `/don't/`，防止其中的 `'` 把后续半篇测试文件误当成字符串剥空！
 * 2. 零误杀恒真伪断言检测（`TAUTOLOGICAL_ASSERTION`）：
 *    - 绝不在字符串已被抹成等长空格的 `clean` 文本上比对（否则 `expect("foo").toBe("bar")` 变 `expect("   ").toBe("   ")` 100% 误报！）；
 *    - 在“去注释但保留字符串原值”的代码上，仅拦截常量自等（`expect(true).toBe(true)`、`assert(true)`）与纯无调用标识符自等（`expect(a.b).toBe(a.b)`）。
 * 3. 拦截空跑假验证命令（`TRIVIAL_VERIFY_CMD`）：阻断 `echo ok`、`true`、`:`、`exit 0` 等糊弄式 `verifyCmd`。
 * 4. 校准 `SWALLOWED_ERROR_TEST` 与 `SELF_MOCKED_SUT` 为精准 `warn`（豁免 `rm/close` 清理块与多文件 `writeScope` 局部依赖 Mock）。
 * 5. 跨平台稳定实测回执（Latest-Owner Superseding Receipts）：
 *    - 采用 LF 归一化 SHA-256，确保 Windows 开发机与 Linux CI 100% 一致；
 *    - 多卡顺序修改共享文件（如 `T01` 与 `T04` 均合法声明 `src/cli.ts`）时，文件预期哈希自动由最新完成持有者 `T04` 继承接管，杜绝 `T01` 假过期！
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import {
  computeNormalizedSha256,
  isExemptSystemFile,
  matchesWriteScope,
  normalizeRelPath,
                   
                  
                     
                                
} from './schema.js';

/** 判断路径是否为常见单元测试/集成测试文件 */
export function isTestFilePath(relPath        )          {
  const norm = normalizeRelPath(relPath);
  return (
    /(?:^|\/)(?:tests?|__tests__|spec|e2e|cypress|playwright)(?:\/|$)/i.test(norm) ||
    /\.(?:test|spec)\.[a-z0-9]+$/i.test(norm) ||
    /(?:^|\/)test_[^/]+\.py$/i.test(norm) ||
    /_test\.(?:py|go|rs)$/i.test(norm) ||
    /(?:Test|Tests|IT)\.(?:java|kt)$/i.test(norm)
  );
}

/** 判断 `/` 在 C/JS/TS 代码中是否处于正则字面量起始位置（而非除法运算符） */
function canStartRegexLiteral(prevNonSpaceChar        , prevWord        )          {
  if (!prevNonSpaceChar) return true;
  if ('=([{:;,!&|?~+-*%^<>'.includes(prevNonSpaceChar)) return true;
  return (
    prevWord === 'return' ||
    prevWord === 'throw' ||
    prevWord === 'case' ||
    prevWord === 'typeof' ||
    prevWord === 'void' ||
    prevWord === 'delete' ||
    prevWord === 'await' ||
    prevWord === 'yield'
  );
}

/**
 * 线性词法扫描器：剥离行/块注释，并可选择是否将字符串与正则字面量内容替换为空格。
 * - `preserveStrings = false`：剥空注释、字符串与正则内部字符（用于安全检测 `.only` / `.skip` / 空函数体，不误伤字符串常量）；
 * - `preserveStrings = true`：仅剥空注释，完整保留字符串字面量原值（专用于零误报检测 `TAUTOLOGICAL_ASSERTION`！）。
 */
export function scanLexicalCode(
  code        ,
  ext        ,
  options                                = {}
)         {
  const isHashCommentLang = ext === '.py' || ext === '.rb' || ext === '.sh';
  const isJsLike =
    ext === '.js' || ext === '.jsx' || ext === '.ts' || ext === '.tsx' || ext === '.mjs' || ext === '.cjs';
  const preserveStrings = options.preserveStrings === true;

  let out = '';
  let i = 0;
  const len = code.length;
  let prevNonSpace = '';
  let prevWord = '';
  let atWordBreak = false;

  const recordVisibleChar = (c        )       => {
    prevNonSpace = c;
    if (/[A-Za-z0-9_$]/.test(c)) {
      prevWord = atWordBreak ? c : (prevWord + c).slice(-16);
    } else {
      prevWord = '';
    }
    atWordBreak = false;
  };

  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];

    // 1. C 系单行注释 `// ...`
    if (!isHashCommentLang && ch === '/' && next === '/') {
      while (i < len && code[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }

    // 2. C 系多行块注释 `/* ... */`
    if (!isHashCommentLang && ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < len && !(code[i] === '*' && code[i + 1] === '/')) {
        out += code[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < len) {
        out += '  ';
        i += 2;
      }
      continue;
    }

    // 3. JS/TS 正则表达式字面量 `/pattern/flags`（防止正则里的 `'` 或 `"` 翻转后续字符串状态！）
    if (isJsLike && ch === '/' && next !== '/' && next !== '*' && canStartRegexLiteral(prevNonSpace, prevWord)) {
      let j = i + 1;
      let inCharClass = false;
      let validRegex = false;
      while (j < len && code[j] !== '\n') {
        if (code[j] === '\\' && j + 1 < len) {
          j += 2;
          continue;
        }
        if (code[j] === '[') inCharClass = true;
        else if (code[j] === ']') inCharClass = false;
        else if (code[j] === '/' && !inCharClass) {
          validRegex = true;
          break;
        }
        j++;
      }
      if (validRegex) {
        const endSlash = j;
        out += '/';
        for (let k = i + 1; k < endSlash; k++) {
          out += preserveStrings ? code[k] : ' ';
        }
        out += '/';
        i = endSlash + 1;
        while (i < len && /[dgimsuvy]/.test(code[i])) {
          out += code[i];
          i++;
        }
        prevNonSpace = '/';
        prevWord = '';
        continue;
      }
    }

    // 4. Python 三引号字符串
    if (
      isHashCommentLang &&
      ((ch === '"' && next === '"' && code[i + 2] === '"') ||
        (ch === "'" && next === "'" && code[i + 2] === "'"))
    ) {
      const quote = ch;
      out += `${quote}${quote}${quote}`;
      i += 3;
      while (
        i < len &&
        !(code[i] === quote && code[i + 1] === quote && code[i + 2] === quote)
      ) {
        out += preserveStrings || code[i] === '\n' ? code[i] : ' ';
        i++;
      }
      if (i < len) {
        out += `${quote}${quote}${quote}`;
        i += 3;
      }
      prevNonSpace = quote;
      prevWord = '';
      continue;
    }

    // 5. Python / Shell `# ...` 行注释
    if (isHashCommentLang && ch === '#') {
      while (i < len && code[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }

    // 6. 单引号、双引号或模板反引号字符串字面量
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      out += quote;
      i++;
      while (i < len && code[i] !== quote) {
        if (code[i] === '\\' && i + 1 < len) {
          out += preserveStrings ? code.slice(i, i + 2) : '  ';
          i += 2;
          continue;
        }
        if (quote !== '`' && code[i] === '\n') {
          break;
        }
        out += preserveStrings || code[i] === '\n' ? code[i] : ' ';
        i++;
      }
      if (i < len && code[i] === quote) {
        out += quote;
        i++;
      }
      prevNonSpace = quote;
      prevWord = '';
      continue;
    }

    if (/\s/.test(ch)) {
      atWordBreak = true;
    } else {
      recordVisibleChar(ch);
    }
    out += ch;
    i++;
  }

  return out;
}

/**
 * 校验任务卡的 `verifyCmd` 是否为空操作糊弄命令（如 `echo ok`、`true`、`:`、`exit 0`）。
 */
export function checkVerifyCmdAuthenticity(task               , issues              )       {
  const cmd = (task.verifyCmd ?? '').trim();
  if (!cmd) return;

  const normalized = cmd.replace(/\s+/g, ' ');
  const isNoop = /^(?:true|:|exit\s+0|rem\b.*|echo(?:\s+[^&|;]+)?)$/i.test(normalized);

  if (isNoop) {
    issues.push({
      level: 'error',
      code: 'TRIVIAL_VERIFY_CMD',
      file: task.file,
      message: `任务卡 [${task.id}] 的 verifyCmd ("${cmd}") 是无实际检验效力的空操作命令。`,
      suggestion: '请将 verifyCmd 替换为真实执行本卡目标测试文件或编译检查的命令。',
    });
  }
}

/**
 * 检测保留字面量后的代码是否存在恒真伪断言（`expect(true).toBe(true)`、`assert.equal(x, x)` 等）。
 */
function detectTautologicalAssertions(
  commentStrippedCode        ,
  ext        
)                {
  const literalSelfPatterns           = [
    /\bexpect\s*\(\s*(true|false|null|undefined|\d+)\s*\)\s*\.\s*(?:toBe|toEqual|toStrictEqual)\s*\(\s*\1\s*\)/,
    /\bassert\s*\.\s*(?:equal|strictEqual|deepEqual|deepStrictEqual)\s*\(\s*(true|false|null|undefined|\d+)\s*,\s*\1\s*[,)]/,
    /\b(?:assert|assertTrue)\s*\(\s*true\s*[,)]/,
    /\bexpect\s*\(\s*true\s*\)\s*\.\s*toBeTruthy\s*\(\s*\)/,
  ];
  if (ext === '.py') {
    literalSelfPatterns.push(/(?:^|\n)\s*assert\s+True\b/);
    literalSelfPatterns.push(/\bself\.assertTrue\s*\(\s*True\s*[,)]/);
  }

  for (const re of literalSelfPatterns) {
    const m = commentStrippedCode.match(re);
    if (m) return m[0].trim();
  }

  // 2. 纯变量/属性访问（不含函数调用括号 `(`，避免误判 `nextId() === nextId()`）自比对
  const identSelfPatterns           = [
    /\bexpect\s*\(\s*([A-Za-z_$][\w$.]*)\s*\)\s*\.\s*(?:toBe|toEqual|toStrictEqual)\s*\(\s*\1\s*\)/,
    /\bassert\s*\.\s*(?:equal|strictEqual|deepEqual|deepStrictEqual)\s*\(\s*([A-Za-z_$][\w$.]*)\s*,\s*\1\s*[,)]/,
  ];
  if (ext === '.py') {
    identSelfPatterns.push(/(?:^|\n)\s*assert\s+([A-Za-z_][\w.]*)\s*==\s*\1(?:\s|$|,)/);
  }

  for (const re of identSelfPatterns) {
    const m = commentStrippedCode.match(re);
    if (m) return m[0].trim();
  }

  return null;
}

/**
 * 检测高风险“吞异常假绿”模式：`try { ... } catch (...) {}` 中 `catch` 完全为空，
 * 且 `try` 块中既无 `fail/unreachable/throw` 也非文件/服务清理语句（`rm/unlink/close/kill/stop`）。
 */
function hasSuspiciousSwallowedCatch(cleanCode        )          {
  const re = /\btry\s*\{([^{}]{1,600})\}\s*catch(?:\s*\([^)]*\))?\s*\{\s*\}/g;
  let m                        ;
  while ((m = re.exec(cleanCode)) !== null) {
    const tryBody = m[1];
    const isTeardown =
      /\b(?:rmSync|rm|unlinkSync|unlink|rmdirSync|close|kill|stop|destroy|cleanup|dispose)\b/i.test(
        tryBody
      );
    const hasExplicitFail = /\b(?:fail|unreachable|Fatal|Fatalf|Error|panic)\b/.test(tryBody);
    if (!isTeardown && !hasExplicitFail) {
      return true;
    }
  }
  return false;
}

/**
 * 检测是否把本卡 `writeScope` 中**所有**非测试实现模块全部整体 Mock 掉了（`vi.mock` / `jest.mock`），
 * 导致测的其实是 Mock 替身而非真实业务代码。
 */
function hasCompleteSelfMockedSut(
  commentStrippedCode        ,
  writeScope          
)          {
  const implScopes = writeScope
    .map(normalizeRelPath)
    .filter((s) => s && !s.includes('*') && !s.endsWith('/') && !isTestFilePath(s));
  if (implScopes.length === 0) return false;

  const mockedSpecifiers           = [];
  const mockRe = /\b(?:vi|jest)\s*\.\s*mock\s*\(\s*['"`]([^'"`]+)['"`]/g;
  let m                        ;
  while ((m = mockRe.exec(commentStrippedCode)) !== null) {
    mockedSpecifiers.push(normalizeRelPath(m[1]));
  }
  if (mockedSpecifiers.length === 0) return false;

  // 仅当本卡声明的所有具体业务实现文件全部命中了模块级 mock 时才告警（避免多文件卡 mock 下游 client 误报）
  return implScopes.every((implRel) => {
    const stem = implRel.replace(/\.[a-z0-9]+$/i, '');
    const baseName = stem.split('/').pop() ?? '';
    return (
      baseName.length > 0 &&
      mockedSpecifiers.some(
        (spec) =>
          spec.endsWith(implRel) ||
          spec.endsWith(stem) ||
          spec.endsWith(`/${baseName}`) ||
          spec === `./${baseName}`
      )
    );
  });
}

/**
 * 对单个测试文件执行全套静态真实性与高阶反假测扫描（供日常 `sdd check` 与 `sdd check --ci` 共用）。
 */
export function scanSingleTestFile(
  projectRoot        ,
  relFile        ,
  issues              ,
  taskWriteScope           = []
)       {
  const normFile = normalizeRelPath(relFile);
  if (/\.(?:types|test-d)\.ts$/i.test(normFile)) return;

  const absFile = join(projectRoot, normFile);
  if (!existsSync(absFile)) return;
  try {
    if (!statSync(absFile).isFile()) return;
  } catch {
    return;
  }

  const rawCode = readFileSync(absFile, 'utf8');
  const ext = extname(normFile).toLowerCase();
  const clean = scanLexicalCode(rawCode, ext, { preserveStrings: false });
  const commentFree = scanLexicalCode(rawCode, ext, { preserveStrings: true });

  // 1. 聚焦测试泄漏（`.only` / `fit` / `fdescribe`）
  if (
    /\b(?:it|test|describe|suite|context)\s*\.\s*only\s*\(/.test(clean) ||
    /\b(?:fit|ftest|fdescribe)\s*\(/.test(clean)
  ) {
    issues.push({
      level: 'error',
      code: 'FAKE_OR_SKIPPED_TEST',
      file: normFile,
      message: `测试文件 ${normFile} 残留了聚焦执行标记 (.only / fit / fdescribe)，会导致其他测试被静默跳过。`,
      suggestion: '请移除 `.only` 并确保整个测试文件全部用例真实运行通过。',
    });
  }

  // 2. 空测试函数体
  const hasEmptyJsTest =
    /\b(?:it|test)\s*\([^,]+,\s*(?:async\s*)?(?:\([^)]*\)|[a-zA-Z_$][\w$]*)\s*=>\s*\{\s*\}\s*\)/.test(
      clean
    ) ||
    /\b(?:it|test)\s*\([^,]+,\s*(?:async\s+)?function\s*\([^)]*\)\s*\{\s*\}\s*\)/.test(clean);
  const hasEmptyPyTest =
    ext === '.py' &&
    /^\s*def\s+test_[a-zA-Z0-9_]+\s*\([^)]*\)\s*:\s*\n\s*(?:pass|\.\.\.)\s*(?:\n|$)/m.test(
      clean
    );
  if (hasEmptyJsTest || hasEmptyPyTest) {
    issues.push({
      level: 'error',
      code: 'FAKE_OR_SKIPPED_TEST',
      file: normFile,
      message: `测试文件 ${normFile} 存在空测试函数体（无任何执行与断言逻辑）。`,
      suggestion: '请针对设计契约编写真实的调用与业务字段断言，严禁空壳测试糊弄过关。',
    });
  }

  // 3. 恒真伪断言（`expect(true).toBe(true)` / `assert.equal(x, x)`）
  const tautology = detectTautologicalAssertions(commentFree, ext);
  if (tautology) {
    issues.push({
      level: 'error',
      code: 'TAUTOLOGICAL_ASSERTION',
      file: normFile,
      message: `测试文件 ${normFile} 存在恒真伪断言 \`${tautology}\`，无法验证任何真实业务行为。`,
      suggestion: '请对被测函数的实际返回值、状态变更或抛出异常进行有意义的契约断言。',
    });
  }

  // 4. 无条件跳过测试
  const hasSkippedTest =
    /\b(?:it|test|describe|suite|context)\s*\.\s*(?:skip|todo)\s*\(/.test(clean) ||
    /\b(?:xit|xtest|xdescribe)\s*\(/.test(clean) ||
    (ext === '.py' && /@(?:pytest\.mark\.skip|unittest\.skip)\b/.test(clean)) ||
    ((ext === '.java' || ext === '.kt') && /@(?:Disabled|Ignore)\b/.test(clean)) ||
    (ext === '.rs' && /#\[\s*ignore\b/.test(clean));

  if (hasSkippedTest) {
    issues.push({
      level: 'warn',
      code: 'FAKE_OR_SKIPPED_TEST',
      file: normFile,
      message: `测试文件 ${normFile} 包含被跳过的测试用例 (.skip / .todo / @Disabled)。`,
      suggestion: '请修复代码使所有相关用例真实通过，禁止通过跳过报错用例凑绿灯。',
    });
  }

  // 5. 多语言零断言信号检测
  let hasAssertion = true;
  if (ext === '.ts' || ext === '.tsx' || ext === '.js' || ext === '.jsx' || ext === '.mjs') {
    hasAssertion = /\b(?:assert|expect|expectTypeOf|should|verify)\b|\.expect\s*\(/.test(clean);
  } else if (ext === '.py') {
    hasAssertion =
      /\bassert\s+|\bpytest\.(?:raises|warns|approx)\b|\bself\.assert[A-Z]\w*\s*\(/.test(clean);
  } else if (ext === '.go') {
    hasAssertion =
      /\bt\.(?:Error|Errorf|Fatal|Fatalf|Fail|FailNow)\s*\(|\b(?:assert|require)\.[A-Z]\w*\s*\(/.test(
        clean
      );
  } else if (ext === '.java' || ext === '.kt') {
    hasAssertion = /\b(?:assert\w+|verify|assertThat)\s*\(|\.andExpect\s*\(/.test(clean);
  } else if (ext === '.rs') {
    hasAssertion = /\b(?:assert|assert_eq|assert_ne|debug_assert)!\s*\(|#\[\s*should_panic\b/.test(
      clean
    );
  }

  if (!hasAssertion && clean.trim().length > 0) {
    issues.push({
      level: 'warn',
      code: 'FAKE_OR_SKIPPED_TEST',
      file: normFile,
      message: `测试文件 ${normFile} 未检测到任何标准断言语句（疑似无断言裸调用测试）。`,
      suggestion: '请确认测试对返回值具体字段、状态码或副作用进行了明确断言。',
    });
  }

  // 6. 空 `catch {}` 吞异常嫌疑提醒（仅 warn，不硬锁死）
  if (hasSuspiciousSwallowedCatch(clean)) {
    issues.push({
      level: 'warn',
      code: 'SWALLOWED_ERROR_TEST',
      file: normFile,
      message: `测试文件 ${normFile} 存在空的 catch {} 块且未在 try 中显式断言失败，可能静默吞掉异常产生假绿灯。`,
      suggestion: '建议使用 assert.rejects / expect(...).rejects 或在 catch 块内明确断言异常对象。',
    });
  }

  // 7. 本卡全部被测实现文件均被模块级 Mock 提醒（仅 warn）
  if (taskWriteScope.length > 0 && hasCompleteSelfMockedSut(commentFree, taskWriteScope)) {
    issues.push({
      level: 'warn',
      code: 'SELF_MOCKED_SUT',
      file: normFile,
      message: `测试文件 ${normFile} 模块级 Mock 了本卡 writeScope 内的全部业务实现文件（疑似自 Mock 被测体本身）。`,
      suggestion: '仅允许 Mock 外部边界依赖（如网络/第三方 SDK），被测业务模块本身必须执行真实逻辑。',
    });
  }
}

/**
 * 构建单张任务卡通过 `verifyCmd` 时的跨平台 LF 归一化实测回执（写入 `task.verifyReceipt`）。
 */
export function buildVerificationReceipt(
  projectRoot        ,
  task               ,
  modifiedFiles          ,
  durationMs        ,
  verifiedAt         = new Date().toISOString()
)                           {
  const normalizedFileHashes                         = {};
  const candidates = new Set        ();

  for (const mod of modifiedFiles) {
    const norm = normalizeRelPath(mod);
    if (norm && !isExemptSystemFile(norm) && task.writeScope.some((s) => matchesWriteScope(norm, s))) {
      candidates.add(norm);
    }
  }
  for (const s of task.writeScope) {
    const norm = normalizeRelPath(s);
    if (norm && !norm.includes('*') && !norm.endsWith('/') && !isExemptSystemFile(norm)) {
      candidates.add(norm);
    }
  }

  for (const relPath of Array.from(candidates).sort()) {
    const absPath = join(projectRoot, relPath);
    if (!existsSync(absPath)) continue;
    try {
      if (statSync(absPath).isFile()) {
        normalizedFileHashes[relPath] = computeNormalizedSha256(readFileSync(absPath));
      }
    } catch {
      // ignore unreadable
    }
  }

  return {
    verifiedAt,
    verifyCmd: task.verifyCmd,
    exitCode: 0,
    durationMs,
    normalizedFileHashes,
  };
}

/**
 * 基于“最新合法持有者覆盖继承（Latest-Owner Superseding）”规则核验已完成卡片的实测回执：
 * - 若 `T01` 验证了 `src/cli.ts (H1)`，而后续已完成的 `T04` 也合法声明并验证了 `src/cli.ts (H2)`，
 *   则 `src/cli.ts` 的权威期望哈希自动继承为 `H2`，绝不误判 `T01` 过期！
 * - 若最新持有者验证之后文件在磁盘上又被改动且未重跑验证，则发出 `STALE_VERIFICATION_RECEIPT` 提醒。
 */
export function verifyLatestOwnerReceipts(
  projectRoot        ,
  state             ,
  issues              ,
  severity                   = 'warn'
)       {
  const latestExpectedByFile = new Map                                                  ();

  for (const task of state.tasks) {
    if (task.status !== 'done') continue;
    // 若后序已完成卡片合法包含某文件但未开启 --run-verify 回执，则释放前序卡片对该共享文件的旧回执约束
    for (const trackedFile of Array.from(latestExpectedByFile.keys())) {
      if (task.writeScope.some((s) => matchesWriteScope(trackedFile, s))) {
        latestExpectedByFile.delete(trackedFile);
      }
    }
    if (task.verifyReceipt?.normalizedFileHashes) {
      for (const [relFile, hash] of Object.entries(task.verifyReceipt.normalizedFileHashes)) {
        latestExpectedByFile.set(normalizeRelPath(relFile), {
          taskId: task.id,
          expectedHash: hash,
        });
      }
    }
  }

  // 若当前正在执行中的卡片（doing）合法声明了该文件，允许其在打卡前自由修改，不提前报过期
  const activeTask =
    state.stage === 'implement'
      ? state.tasks.find((t) => t.id === state.activeTaskId && t.status !== 'done')
      : null;

  for (const [relFile, owner] of latestExpectedByFile.entries()) {
    if (activeTask && activeTask.writeScope.some((s) => matchesWriteScope(relFile, s))) {
      continue;
    }
    const absPath = join(projectRoot, relFile);
    if (!existsSync(absPath)) {
      issues.push({
        level: severity,
        code: 'STALE_VERIFICATION_RECEIPT',
        file: relFile,
        message: `已完成任务卡 [${owner.taskId}] 实测验证过的文件 ${relFile} 已被删除，验证回执已过期。`,
        suggestion: '请确认删除是否符合预期，并在收尾前重新运行完整测试套件验证。',
      });
      continue;
    }
    try {
      const currentHash = computeNormalizedSha256(readFileSync(absPath));
      if (currentHash !== owner.expectedHash) {
        issues.push({
          level: severity,
          code: 'STALE_VERIFICATION_RECEIPT',
          file: relFile,
          message: `文件 ${relFile} 在任务卡 [${owner.taskId}] 通过实测验证后又发生了内容修改，实测回执已过期。`,
          suggestion: `请重新运行验证命令或执行 \`sdd check --run-verify\` 刷新实测凭证。`,
        });
      }
    } catch {
      // ignore
    }
  }
}

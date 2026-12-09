/**
 * @file src/index.ts
 * @description `aicoding-sdd-foundation` 公开编程式 SDK 入口（供 IDE 插件、评测流水线或外部编排器直接 `import`）。
 */

export * from '../src/core/schema.js';
export * from '../src/core/rootResolver.js';
export * from '../src/core/fileView.js';
export * from '../src/core/reconcile.js';
export * from '../src/core/workspace.js';
export * from '../src/core/navigator.js';
export * from '../src/core/artifactGraph.js';
export * from '../src/core/checker.js';
export * from '../src/core/sandbox.js';
export * from '../src/core/testGuard.js';
export * from '../src/core/memory.js';
export * from '../src/core/specs.js';
export * from '../src/core/lifecycle.js';
export * from '../src/core/runtimeHome.js';
export * from '../src/adapters/toolRegistry.js';
export * from '../src/adapters/hostAdapter.js';
export { CLI_COMMAND_SPECS, parseArgs } from '../src/cli/args.js';
export { runCli } from '../src/cli/index.js';

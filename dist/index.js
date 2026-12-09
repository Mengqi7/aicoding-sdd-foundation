/**
 * @file src/index.ts
 * @description `aicoding-sdd-foundation` 公开编程式 SDK 入口（供 IDE 插件、评测流水线或外部编排器直接 `import`）。
 */

export * from './core/schema.js';
export * from './core/rootResolver.js';
export * from './core/fileView.js';
export * from './core/reconcile.js';
export * from './core/workspace.js';
export * from './core/navigator.js';
export * from './core/artifactGraph.js';
export * from './core/checker.js';
export * from './core/sandbox.js';
export * from './core/testGuard.js';
export * from './core/memory.js';
export * from './core/specs.js';
export * from './core/lifecycle.js';
export * from './core/runtimeHome.js';
export * from './adapters/toolRegistry.js';
export * from './adapters/hostAdapter.js';
export { CLI_COMMAND_SPECS, parseArgs } from './cli/args.js';
export { runCli } from './cli/index.js';

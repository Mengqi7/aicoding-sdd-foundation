/**
 * @file src/index.ts
 * @description `aicoding-sdd-foundation` 公开编程式 SDK 入口（供 IDE 插件、评测流水线或外部编排器直接 `import`）。
 */

export * from './core/schema.ts';
export * from './core/rootResolver.ts';
export * from './core/fileView.ts';
export * from './core/reconcile.ts';
export * from './core/workspace.ts';
export * from './core/navigator.ts';
export * from './core/artifactGraph.ts';
export * from './core/checker.ts';
export * from './core/sandbox.ts';
export * from './core/testGuard.ts';
export * from './core/memory.ts';
export * from './core/specs.ts';
export * from './core/lifecycle.ts';
export * from './core/runtimeHome.ts';
export * from './adapters/toolRegistry.ts';
export * from './adapters/hostAdapter.ts';
export { CLI_COMMAND_SPECS, parseArgs } from './cli/args.ts';
export { runCli } from './cli/index.ts';

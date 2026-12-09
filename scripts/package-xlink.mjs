import { mkdirSync, readdirSync, lstatSync, copyFileSync, existsSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--out') throw new Error('Usage: node scripts/package-xlink.mjs --out <new-directory>');
const output = resolve(args[1]);
if (existsSync(output)) throw new Error('OUTPUT_EXISTS: refuse to overwrite release');
function copyTree(source, target) {
  const stat = lstatSync(source);
  if (stat.isSymbolicLink()) throw new Error('SYMLINK_REJECTED: ' + source);
  if (stat.isDirectory()) {
    mkdirSync(target, { recursive: true });
    for (const name of readdirSync(source).sort()) copyTree(join(source, name), join(target, name));
  } else if (stat.isFile()) { mkdirSync(dirname(target), { recursive: true }); copyFileSync(source, target); }
  else throw new Error('UNSUPPORTED_FILE: ' + source);
}
const skill = join(output, 'xlink-sdd');
copyTree(join(root, 'distribution/xlink-sdd'), skill);
const runtime = join(skill, 'scripts/runtime');
for (const name of ['src', 'skills', 'templates', 'bin']) copyTree(join(root, name), join(runtime, name));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
writeFileSync(join(runtime, 'package.json'), JSON.stringify({ name: pkg.name, version: pkg.version, type: 'module', engines: pkg.engines }, null, 2) + '\n');
console.log(JSON.stringify({ skillDirectory: skill, version: pkg.version, marketplaceValidated: false }));

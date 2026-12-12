/**
 * Cross-platform task runner.
 *
 * `npm run dev` used to be `node scripts/build.mjs --dev && node scripts/serve.mjs`.
 * The `&&` chaining is a shell feature: it works in cmd.exe and POSIX sh, but
 * fails in Windows PowerShell with "The token '&&' is not a valid statement
 * separator in this version". This runs each step through Node instead, so the
 * same command works everywhere.
 *
 *   node scripts/run.mjs build:dev serve
 *   node scripts/run.mjs build test check
 */
import { spawn } from 'node:child_process';

/** Named tasks map to the npm script they replace. */
const TASKS = {
  'build': [process.execPath, ['scripts/build.mjs']],
  'build:dev': [process.execPath, ['scripts/build.mjs', '--dev']],
  'serve': [process.execPath, ['scripts/serve.mjs']],
  'test': [process.execPath, ['--test', 'tests/data.test.mjs', 'tests/build.test.mjs', 'tests/serve.test.mjs', 'tests/devbuild.test.mjs', 'tests/engines.test.mjs']],
  'check:main': [process.execPath, ['scripts/check.mjs', 'main']],
  'check:explore': [process.execPath, ['scripts/check.mjs', 'explore']],
  'check:credits': [process.execPath, ['scripts/check.mjs', 'credits']],
  'test:browser': ['npx', ['playwright', 'test']],
};

// Allow `--port 4174` to be forwarded to the task that accepts it.
const rawArgs = process.argv.slice(2);
const names = rawArgs.filter((arg) => !arg.startsWith('--') && TASKS[arg]);
const extra = rawArgs.filter((arg) => arg.startsWith('--'));

if (!names.length) {
  console.error(`usage: node scripts/run.mjs ${Object.keys(TASKS).join(' ')} [--extra]`);
  process.exit(1);
}

const run = (name) => new Promise((resolve) => {
  const [command, args] = TASKS[name];
  // Only forward flags to serve, which is the one task that accepts them.
  const finalArgs = name === 'serve' ? [...args, ...extra] : args;
  const child = spawn(command, finalArgs, { stdio: 'inherit', shell: false });
  child.on('exit', (code) => resolve(code ?? 1));
  child.on('error', (error) => {
    console.error(`  ${name} failed to start: ${error.message}`);
    resolve(1);
  });
});

let exitCode = 0;
for (const name of names) {
  // `serve` blocks forever, so nothing after it would ever run — that is fine
  // for `dev`, where it is deliberately the last step.
  exitCode = await run(name);
  if (exitCode !== 0) break;
}
process.exit(exitCode);
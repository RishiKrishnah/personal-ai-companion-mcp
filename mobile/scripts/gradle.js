const { spawnSync } = require('node:child_process');
const path = require('node:path');

const task = process.argv[2];
const allowedTasks = new Set([
  'assembleDebug',
  'installDebug',
  'assembleRelease',
  'clean',
]);

if (!task || !allowedTasks.has(task)) {
  console.error(
    'Usage: node scripts/gradle.js <assembleDebug|installDebug|assembleRelease|clean>',
  );
  process.exit(2);
}

const isWindows = process.platform === 'win32';
const androidDir = path.resolve(__dirname, '..', 'android');

// Invoke the wrapper through bash on Unix so builds also work when the
// repository checkout does not preserve the executable bit on gradlew.
const command = isWindows ? 'gradlew.bat' : 'bash';
const args = isWindows ? [task] : ['./gradlew', task];

const result = spawnSync(command, args, {
  cwd: androidDir,
  stdio: 'inherit',
  shell: isWindows,
});

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 1);

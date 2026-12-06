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
const wrapper = isWindows ? 'gradlew.bat' : './gradlew';
const androidDir = path.resolve(__dirname, '..', 'android');

const result = spawnSync(wrapper, [task], {
  cwd: androidDir,
  stdio: 'inherit',
  shell: isWindows,
});

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 1);

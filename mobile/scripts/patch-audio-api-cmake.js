const fs = require('node:fs');
const path = require('node:path');

const buildGradle = path.join(
  __dirname,
  '..',
  'node_modules',
  'react-native-audio-api',
  'android',
  'build.gradle',
);

if (!fs.existsSync(buildGradle)) {
  console.warn('[postinstall] react-native-audio-api Android build.gradle not found; skipping CMake path workaround.');
  process.exit(0);
}

let source = fs.readFileSync(buildGradle, 'utf8');
if (source.includes('-DCMAKE_OBJECT_PATH_MAX=250')) {
  console.log('[postinstall] react-native-audio-api CMake object path limit already configured.');
  process.exit(0);
}

const anchor = '        def cmakeArgs = [';
if (!source.includes(anchor)) {
  console.warn('[postinstall] Could not find react-native-audio-api cmakeArgs block; no changes made.');
  process.exit(0);
}

source = source.replace(
  anchor,
  anchor + '\n          "-DCMAKE_OBJECT_PATH_MAX=250",',
);
fs.writeFileSync(buildGradle, source, 'utf8');
console.log('[postinstall] Applied react-native-audio-api CMake object path workaround (250 characters).');

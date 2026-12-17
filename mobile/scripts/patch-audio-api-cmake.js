const fs = require('node:fs');
const path = require('node:path');

const audioApiAndroid = path.join(__dirname, '..', 'node_modules', 'react-native-audio-api', 'android');
const buildGradle = path.join(audioApiAndroid, 'build.gradle');
const cmakeLists = path.join(audioApiAndroid, 'src', 'main', 'cpp', 'audioapi', 'CMakeLists.txt');

if (!fs.existsSync(cmakeLists)) {
  console.warn('[postinstall] react-native-audio-api Android CMakeLists.txt not found; skipping Windows path workaround.');
  process.exit(0);
}

// Remove the earlier ineffective object-path-length workaround.
if (fs.existsSync(buildGradle)) {
  const gradleSource = fs.readFileSync(buildGradle, 'utf8');
  const cleanedGradle = gradleSource.replace(/^\s*"-DCMAKE_OBJECT_PATH_MAX=(?:200|250)",?\r?\n/m, '');
  if (cleanedGradle !== gradleSource) fs.writeFileSync(buildGradle, cleanedGradle, 'utf8');
}

let source = fs.readFileSync(cmakeLists, 'utf8');

// Newer upstream versions already use relative source paths.
if (source.includes('ANDROID_CPP_SOURCES_ABS') && source.includes('file(RELATIVE_PATH')) {
  console.log('[postinstall] react-native-audio-api already contains the Windows-safe relative-source-path fix.');
  process.exit(0);
}

const oldGlobs =
  'file(GLOB_RECURSE ANDROID_CPP_SOURCES CONFIGURE_DEPENDS "\${ANDROID_CPP_DIR}/audioapi/*.cpp")\\n' +
  'file(GLOB_RECURSE COMMON_CPP_SOURCES CONFIGURE_DEPENDS "\${COMMON_CPP_DIR}/audioapi/*.cpp" "\${COMMON_CPP_DIR}/audioapi/*.c")';

const relativeGlobs =
  'file(GLOB_RECURSE ANDROID_CPP_SOURCES_ABS CONFIGURE_DEPENDS "\${ANDROID_CPP_DIR}/audioapi/*.cpp")\\n' +
  'file(GLOB_RECURSE COMMON_CPP_SOURCES_ABS CONFIGURE_DEPENDS "\${COMMON_CPP_DIR}/audioapi/*.cpp" "\${COMMON_CPP_DIR}/audioapi/*.c")\\n' +
  'file(GLOB_RECURSE DSP_CPP_SOURCES_ABS CONFIGURE_DEPENDS "\${COMMON_CPP_DIR}/audioapi/dsp/*.cpp")\\n\\n' +
  '# Convert absolute Windows source paths to relative paths so Ninja never\\n' +
  '# creates object directories containing a drive-letter segment such as C_/.\\n' +
  'foreach(src IN LISTS ANDROID_CPP_SOURCES_ABS)\\n' +
  '  file(RELATIVE_PATH rel_src "\${CMAKE_CURRENT_SOURCE_DIR}" "\${src}")\\n' +
  '  list(APPEND ANDROID_CPP_SOURCES "\${rel_src}")\\n' +
  'endforeach()\\n' +
  'foreach(src IN LISTS COMMON_CPP_SOURCES_ABS)\\n' +
  '  file(RELATIVE_PATH rel_src "\${CMAKE_CURRENT_SOURCE_DIR}" "\${src}")\\n' +
  '  list(APPEND COMMON_CPP_SOURCES "\${rel_src}")\\n' +
  'endforeach()\\n' +
  'foreach(src IN LISTS DSP_CPP_SOURCES_ABS)\\n' +
  '  file(RELATIVE_PATH rel_src "\${CMAKE_CURRENT_SOURCE_DIR}" "\${src}")\\n' +
  '  list(APPEND DSP_CPP_SOURCES "\${rel_src}")\\n' +
  'endforeach()';

if (!source.includes(oldGlobs)) {
  console.warn('[postinstall] Unrecognized react-native-audio-api CMakeLists.txt layout; no CMake changes made.');
  process.exit(0);
}

source = source.replace(oldGlobs, relativeGlobs);
source = source.replace(
  /list\(REMOVE_ITEM COMMON_CPP_SOURCES\s+"\$\{COMMON_CPP_DIR\}\/audioapi\/libs\/ffmpeg\/FFmpegDecoding\.cpp"\s*\)/,
  'list(FILTER COMMON_CPP_SOURCES EXCLUDE REGEX ".*FFmpegDecoding\\\\.cpp$")',
);
source = source.replace(/\$\{COMMON_CPP_SOURCES\}\/dsp\/\*\.cpp/g, '\${DSP_CPP_SOURCES}');

fs.writeFileSync(cmakeLists, source, 'utf8');
console.log('[postinstall] Applied Windows-safe relative C++ source paths to react-native-audio-api CMakeLists.txt.');

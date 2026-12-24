const fs = require('node:fs');
const path = require('node:path');

const sacCMake = path.join(__dirname, '..', 'node_modules', 'react-native-safe-area-context', 'android', 'src', 'main', 'jni', 'CMakeLists.txt');
if (fs.existsSync(sacCMake)) {
  let content = fs.readFileSync(sacCMake, 'utf8');
  if (!content.includes('build/generated/source/codegen/jni')) {
    content = content.replace(
      'target_include_directories(\n  ${LIB_TARGET_NAME}\n  PUBLIC\n  .\n  ${LIB_COMMON_DIR}\n)',
      'target_include_directories(\n  ${LIB_TARGET_NAME}\n  PUBLIC\n  .\n  ${LIB_COMMON_DIR}\n  ${CMAKE_CURRENT_SOURCE_DIR}/../../../build/generated/source/codegen/jni\n  ${CMAKE_CURRENT_SOURCE_DIR}/../../../build/generated/source/codegen/jni/react/renderer/components/safeareacontext\n)'
    );
    fs.writeFileSync(sacCMake, content, 'utf8');
    console.log('[patch-sac] Added codegen include directories to safe-area-context CMakeLists.txt');
  }
}

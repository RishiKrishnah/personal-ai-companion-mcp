const fs = require('node:fs');
const path = require('node:path');

const audioApiRoot = path.join(__dirname, '..', 'node_modules', 'react-native-audio-api');
const audioApiAndroid = path.join(audioApiRoot, 'android');
const cmakeLists = path.join(audioApiAndroid, 'src', 'main', 'cpp', 'audioapi', 'CMakeLists.txt');
const sourceCommonCpp = path.join(audioApiRoot, 'common', 'cpp');
const destCommonCpp = path.join(audioApiAndroid, 'src', 'main', 'cpp', 'audioapi', 'common');
const sourceAndroidCpp = path.join(audioApiAndroid, 'src', 'main', 'cpp', 'audioapi', 'android');
const destAndroidCpp = path.join(audioApiAndroid, 'src', 'main', 'cpp', 'audioapi', 'common', 'audioapi', 'android');

function copyRecursiveSync(src, dest) {
  if (!fs.existsSync(src)) return;
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (let entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyRecursiveSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

console.log('[postinstall] Copying common/cpp to local audioapi/common directory...');
copyRecursiveSync(sourceCommonCpp, destCommonCpp);

console.log('[postinstall] Copying android C++ sources into common/audioapi/android...');
copyRecursiveSync(sourceAndroidCpp, destAndroidCpp);

// Flatten miniaudio decoder .c files to common/audioapi/ to avoid deep nested Windows/Ninja mkdir issues
try {
  fs.copyFileSync(
    path.join(sourceCommonCpp, 'audioapi', 'libs', 'miniaudio', 'decoders', 'libvorbis', 'miniaudio_libvorbis.c'),
    path.join(destCommonCpp, 'audioapi', 'miniaudio_libvorbis.c')
  );
  fs.copyFileSync(
    path.join(sourceCommonCpp, 'audioapi', 'libs', 'miniaudio', 'decoders', 'libopus', 'miniaudio_libopus.c'),
    path.join(destCommonCpp, 'audioapi', 'miniaudio_libopus.c')
  );
  console.log('[postinstall] Successfully flattened miniaudio decoders.');
} catch (e) {
  console.warn('[postinstall] Could not flatten miniaudio decoders:', e.message);
}

if (!fs.existsSync(cmakeLists)) {
  console.warn('[postinstall] react-native-audio-api Android CMakeLists.txt not found.');
  process.exit(0);
}

const localCMakeContent = `cmake_minimum_required(VERSION 3.12.0)

set(COMMON_CPP_DIR "common")

file(GLOB_RECURSE ALL_CPP_SOURCES CONFIGURE_DEPENDS "\${COMMON_CPP_DIR}/audioapi/*.cpp" "\${COMMON_CPP_DIR}/audioapi/*.c")
list(FILTER ALL_CPP_SOURCES EXCLUDE REGEX ".*libs/miniaudio/decoders/.*")

if (NOT RN_AUDIO_API_FFMPEG_ENABLED)
  list(FILTER ALL_CPP_SOURCES EXCLUDE REGEX ".*FfmpegDecoder\\\\.cpp$")
endif()

set(rel_miniaudio_impl "\${COMMON_CPP_DIR}/audioapi/utils/MiniaudioImplementation.cpp")
set(rel_miniaudio_vorbis "\${COMMON_CPP_DIR}/audioapi/miniaudio_libvorbis.c")
set(rel_miniaudio_opus "\${COMMON_CPP_DIR}/audioapi/miniaudio_libopus.c")
set(rel_pffft_double "\${COMMON_CPP_DIR}/audioapi/dsp/r8brain/fft/pffft_double.c")
set(rel_audio_thread_guard "\${COMMON_CPP_DIR}/audioapi/utils/AudioThreadGuard.cpp")

file(GLOB_RECURSE DSP_CPP_SOURCES CONFIGURE_DEPENDS "\${COMMON_CPP_DIR}/audioapi/dsp/*.cpp")
set_source_files_properties(
  \${DSP_CPP_SOURCES}
  PROPERTIES
  COMPILE_FLAGS "-O3"
)

set(rel_android_decoding "\${COMMON_CPP_DIR}/audioapi/android/AndroidDecoding.cpp")
set_source_files_properties(
  "\${rel_android_decoding}"
  PROPERTIES
  COMPILE_FLAGS "-O3 -D__ANDROID_UNAVAILABLE_SYMBOLS_ARE_WEAK__ -Werror=unguarded-availability"
)

set_source_files_properties(
  "\${rel_miniaudio_impl}"
  "\${rel_miniaudio_vorbis}"
  "\${rel_miniaudio_opus}"
  PROPERTIES
  COMPILE_FLAGS "-O3"
)

set(rel_throughput_hint "\${COMMON_CPP_DIR}/audioapi/android/ThroughputHintSession.cpp")
set_source_files_properties(
  "\${rel_throughput_hint}"
  PROPERTIES
  COMPILE_FLAGS "-D__ANDROID_UNAVAILABLE_SYMBOLS_ARE_WEAK__ -Werror=unguarded-availability"
)

if(CMAKE_C_COMPILER_ID MATCHES "Clang")
  set_source_files_properties(
    "\${rel_pffft_double}"
    PROPERTIES
    COMPILE_FLAGS "-Wno-#pragma-messages"
  )
endif()

set(rel_decoding_ds "\${COMMON_CPP_DIR}/audioapi/android/AndroidDecodingDataSource.cpp")
set_source_files_properties(
  "\${rel_decoding_ds}"
  PROPERTIES
  COMPILE_FLAGS "-D__ANDROID_UNAVAILABLE_SYMBOLS_ARE_WEAK__ -Werror=unguarded-availability"
)

set(INCLUDE_DIR "\${COMMON_CPP_DIR}/audioapi/external/include")
set(FFMPEG_INCLUDE_DIR "\${COMMON_CPP_DIR}/audioapi/external/include_ffmpeg")
set(EXTERNAL_DIR "\${CMAKE_SOURCE_DIR}/../common/cpp/audioapi/external/android")
set(JNI_LIBS_DIR "\${CMAKE_SOURCE_DIR}/src/main/jniLibs")

add_library(react-native-audio-api SHARED
  \${ALL_CPP_SOURCES}
  "\${rel_miniaudio_vorbis}"
  "\${rel_miniaudio_opus}"
  \$<$<CONFIG:Debug>:\${rel_audio_thread_guard}>
)

if (NOT RN_AUDIO_API_STATIC_EXTERNAL_LIBS_DISABLED)
  foreach(lib IN ITEMS opus opusfile ogg vorbis vorbisenc vorbisfile crypto ssl)
    add_library(\${lib} STATIC IMPORTED)
    set_target_properties(\${lib} PROPERTIES IMPORTED_LOCATION \${EXTERNAL_DIR}/\${ANDROID_ABI}/lib\${lib}.a)
  endforeach()
endif()

if (RN_AUDIO_API_FFMPEG_ENABLED)
  foreach (lib IN ITEMS avcodec avformat avutil swresample)
    add_library(\${lib} SHARED IMPORTED)
    set_target_properties(\${lib} PROPERTIES IMPORTED_LOCATION \${JNI_LIBS_DIR}/\${ANDROID_ABI}/lib\${lib}.so)
  endforeach()
endif()

find_package(ReactAndroid REQUIRED CONFIG)
find_package(fbjni REQUIRED CONFIG)
find_package(oboe REQUIRED CONFIG)

if(\${CMAKE_BUILD_TYPE} MATCHES "Debug")
  set(BUILD_TYPE "debug")
else()
  set(BUILD_TYPE "release")
endif()

target_include_directories(
  react-native-audio-api
  PUBLIC
    "\${COMMON_CPP_DIR}"
  PRIVATE
    "\${REACT_NATIVE_DIR}/ReactCommon"
    "\${REACT_NATIVE_DIR}/ReactCommon/jsiexecutor"
    "\${REACT_NATIVE_DIR}/ReactAndroid/src/main/jni/react/turbomodule"
    "\${REACT_NATIVE_DIR}/ReactCommon/callinvoker"
)

if(NOT RN_AUDIO_API_STATIC_EXTERNAL_LIBS_DISABLED)
  target_include_directories(
    react-native-audio-api
    PRIVATE
      "\${INCLUDE_DIR}"
      "\${INCLUDE_DIR}/opus"
      "\${INCLUDE_DIR}/vorbis"
  )
endif()

if(RN_AUDIO_API_FFMPEG_ENABLED)
  target_include_directories(
    react-native-audio-api
    PRIVATE
      "\${FFMPEG_INCLUDE_DIR}"
  )
endif()

set(LINK_LIBRARIES
  ReactAndroid::jsi
  fbjni::fbjni
  android
  log
  mediandk
  oboe::oboe
)

set(RN_VERSION_LINK_LIBRARIES
  ReactAndroid::reactnative
)

if (RN_AUDIO_API_FFMPEG_ENABLED)
  target_compile_definitions(
    react-native-audio-api
    PRIVATE RN_AUDIO_API_FFMPEG_ENABLED=1
  )
endif()

target_compile_definitions(
  react-native-audio-api
  PRIVATE \$<$<CONFIG:Debug>:DEBUG>
)

if(HAVE_ARM_NEON_INTRINSICS)
  target_compile_definitions(react-native-audio-api PRIVATE HAVE_ARM_NEON_INTRINSICS=1)
elseif(HAVE_X86_SSE2)
  target_compile_definitions(react-native-audio-api PRIVATE HAVE_X86_SSE2=1)
endif()

if (RN_AUDIO_API_STATIC_EXTERNAL_LIBS_DISABLED)
  target_compile_definitions(
    react-native-audio-api
    PRIVATE
    RN_AUDIO_API_STATIC_EXTERNAL_LIBS_DISABLED=1
    MA_NO_LIBOPUS=1
    MA_NO_LIBVORBIS=1
  )
endif()

target_link_libraries(react-native-audio-api
  \${LINK_LIBRARIES}
  \${RN_VERSION_LINK_LIBRARIES}
  z
)

if(NOT RN_AUDIO_API_STATIC_EXTERNAL_LIBS_DISABLED)
  target_link_libraries(react-native-audio-api
    opusfile
    opus
    ogg
    vorbis
    vorbisenc
    vorbisfile
  )
endif()

if(RN_AUDIO_API_FFMPEG_ENABLED)
  target_link_libraries(react-native-audio-api
    avcodec
    avformat
    avutil
    swresample
  )
endif()
`;

fs.writeFileSync(cmakeLists, localCMakeContent, 'utf8');
console.log('[postinstall] Successfully configured flattened miniaudio decoders CMakeLists.txt for react-native-audio-api.');

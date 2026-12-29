import configPlugins from 'expo/config-plugins';

// The ninja bundled with the default CMake (3.22.1) cannot handle Windows paths over 260
// characters, which native modules reach inside pnpm's store. This CMake ships ninja 1.12.
const CMAKE_VERSION = '3.31.6';

const gradleSnippet = `subprojects { subproject ->
  ['com.android.application', 'com.android.library'].each { pluginId ->
    subproject.plugins.withId(pluginId) {
      subproject.android.externalNativeBuild.cmake.version = '${CMAKE_VERSION}'
    }
  }
}

`;

// Expo's root plugin evaluates the subprojects, so the version must be set before it is applied.
const FIRST_ROOT_PLUGIN = 'apply plugin:';

export default function withCmakeVersion(config) {
  return configPlugins.withProjectBuildGradle(config, (gradleConfig) => {
    const { modResults } = gradleConfig;
    if (modResults.language !== 'groovy') {
      throw new Error('withCmakeVersion expects a Groovy build.gradle');
    }
    if (modResults.contents.includes(gradleSnippet)) {
      return gradleConfig;
    }
    const insertAt = modResults.contents.indexOf(FIRST_ROOT_PLUGIN);
    if (insertAt === -1) {
      throw new Error(`withCmakeVersion could not find "${FIRST_ROOT_PLUGIN}" in build.gradle`);
    }
    modResults.contents =
      modResults.contents.slice(0, insertAt) + gradleSnippet + modResults.contents.slice(insertAt);
    return gradleConfig;
  });
}

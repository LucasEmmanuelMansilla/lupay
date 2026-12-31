import configPlugins from 'expo/config-plugins';

// With a keyboard, the focus could not leave a list. When nothing follows, React Native 0.88 looks
// again inside the list and takes anything further to the right, even if it is above. Without that
// search Android decides, and it does leave. The arrows still reach what is out of sight. Try without
// this plugin when React Native changes: press Tab until the focus goes from the conversation to the
// field below it.
const LOADED = 'loadReactNative(this)\n';

const FLAGS = 'com.facebook.react.internal.featureflags';
const snippet = `    ${FLAGS}.ReactNativeFeatureFlags.dangerouslyForceOverride(
      object : ${FLAGS}.ReactNativeNewArchitectureFeatureFlagsDefaults() {
        override fun enableCustomFocusSearchOnClippedElementsAndroid(): Boolean = false
      }
    )
`;

export default function withKeyboardExit(config) {
  return configPlugins.withMainApplication(config, (applicationConfig) => {
    const { modResults } = applicationConfig;
    if (modResults.contents.includes(snippet)) {
      return applicationConfig;
    }
    const at = modResults.contents.indexOf(LOADED);
    if (at === -1) {
      throw new Error(`withKeyboardExit could not find "${LOADED.trim()}" in MainApplication`);
    }
    const insertAt = at + LOADED.length;
    modResults.contents =
      modResults.contents.slice(0, insertAt) + snippet + modResults.contents.slice(insertAt);
    return applicationConfig;
  });
}

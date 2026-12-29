import { StyleSheet, Text, View } from 'react-native';

// Placeholder until the visual direction is chosen in M3.
export default function HomeRoute() {
  return (
    <View style={styles.screen}>
      <Text accessibilityRole="header" style={styles.title}>
        LuPay
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'white' },
  title: { color: 'black' },
});

import { Tabs } from 'expo-router/js-tabs';
import { TabBar } from '../../components/TabBar';
import { useAppTheme } from '../../theme';

export default function TabsLayout() {
  const { c } = useAppTheme();
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        // Each tab has its own stack with a native header.
        headerShown: false,
        animation: 'none',
        sceneStyle: { backgroundColor: c.bg },
      }}
    >
      <Tabs.Screen name="(home)" />
      <Tabs.Screen name="transactions" />
      <Tabs.Screen name="accounts" />
      <Tabs.Screen name="emis" />
      <Tabs.Screen name="settings" />
    </Tabs>
  );
}

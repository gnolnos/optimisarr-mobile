import { NavigationContainer, DefaultTheme, type Theme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { StatusBar } from 'expo-status-bar';
import { Text } from 'react-native';
import type { RootStackParamList, TabParamList } from './src/nav';
import { C } from './src/theme';
import { LanguageProvider, useLang } from './src/i18n';
import { JobsProvider } from './src/state/JobsContext';

import StatusScreen from './src/screens/StatusScreen';
import JobsScreen from './src/screens/JobsScreen';
import ApproveScreen from './src/screens/ApproveScreen';
import WorkersScreen from './src/screens/WorkersScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import JobDetailScreen from './src/screens/JobDetailScreen';
import LibrariesScreen from './src/screens/LibrariesScreen';
import ScheduleScreen from './src/screens/ScheduleScreen';
import LibraryScreen from './src/screens/LibraryScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();

const darkTheme: Theme = {
  dark: true,
  colors: {
    primary: C.accent,
    background: C.bg,
    card: C.card,
    text: C.text,
    border: C.border,
    notification: C.accent,
  },
  fonts: DefaultTheme.fonts,
};

function TabIcon({ label }: { label: string }) {
  return <Text style={{ fontSize: 17, color: C.text }}>{label}</Text>;
}

function Tabs() {
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: { backgroundColor: C.card, borderTopColor: C.border },
        tabBarActiveTintColor: C.accent,
        tabBarInactiveTintColor: C.muted,
      }}
    >
      <Tab.Screen name="Status" component={StatusScreen} options={{ tabBarIcon: () => <TabIcon label="●" /> }} />
      <Tab.Screen name="Jobs" component={JobsScreen} options={{ tabBarIcon: () => <TabIcon label="▤" /> }} />
      <Tab.Screen name="Approve" component={ApproveScreen} options={{ tabBarIcon: () => <TabIcon label="✓" /> }} />
      <Tab.Screen name="Workers" component={WorkersScreen} options={{ tabBarIcon: () => <TabIcon label="🖥" /> }} />
      <Tab.Screen name="Settings" component={SettingsScreen} options={{ tabBarIcon: () => <TabIcon label="⚙" /> }} />
    </Tab.Navigator>
  );
}

// Inside LanguageProvider, so the native headers follow the language switch too.
function Root() {
  const { t } = useLang();
  return (
    <NavigationContainer theme={darkTheme}>
      <StatusBar style="light" />
      <Stack.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: C.card },
          headerTintColor: C.text,
          headerBackButtonDisplayMode: 'minimal',
        }}
      >
        <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
        <Stack.Screen name="JobDetail" component={JobDetailScreen} options={{ title: t('jd_title') }} />
        <Stack.Screen name="Libraries" component={LibrariesScreen} options={{ title: t('lib_title') }} />
        <Stack.Screen name="Library" component={LibraryScreen} options={({ route }) => ({ title: route.params.name })} />
        <Stack.Screen name="Schedule" component={ScheduleScreen} options={{ title: t('sch_title') }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <JobsProvider>
        <Root />
      </JobsProvider>
    </LanguageProvider>
  );
}

import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY_NOTIFY = 'opti.notify';

// Required so in-app (foreground) notifications actually surface as banners instead of being
// silently swallowed by the OS handler on iOS/Android.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function isNotifyEnabled(): Promise<boolean> {
  return (await AsyncStorage.getItem(KEY_NOTIFY)) === 'on';
}

export async function setNotifyEnabled(on: boolean): Promise<void> {
  await AsyncStorage.setItem(KEY_NOTIFY, on ? 'on' : 'off');
}

// Returns true once the OS lets us schedule local notifications. On iOS the status starts at
// "undetermined", and only then does requestPermissionsAsync() show the system dialog — so this is
// meant to be called from a user gesture (the Settings toggle), not from behind a data refresh.
export async function ensureNotifyPermission(): Promise<boolean> {
  const existing = await Notifications.getPermissionsAsync();
  if (existing.granted) return true;
  if (existing.status !== 'undetermined') return false; // denied/blocked — iOS won't re-ask in-app
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

export async function notify(title: string, body: string): Promise<void> {
  try {
    await Notifications.scheduleNotificationAsync({
      content: { title, body, sound: 'default' },
      trigger: null,
    });
  } catch {
    // Best-effort: a failing notification must never break a job refresh or the UI.
  }
}

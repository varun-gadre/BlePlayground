import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import 'react-native-reanimated';

import { useBlePermissions } from '@/hooks/use-ble-permissions';
import { useColorScheme } from '@/hooks/use-color-scheme';

export const unstable_settings = {
  anchor: '(tabs)',
};

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const { isGranted, isLoading, error, showPermissionAlert } = useBlePermissions();
  console.log('isGranted', isGranted);
  console.log('isLoading', isLoading);
  console.log('error', error);
  useEffect(() => {
    // Show permission alert if BLE permissions are not granted and not loading
    if (!isLoading && !isGranted && error) {
      showPermissionAlert();
    }
  }, [isGranted, isLoading, error, showPermissionAlert]);

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
      </Stack>
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}

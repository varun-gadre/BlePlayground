import { useEffect, useState } from "react";
import { Alert, Linking, PermissionsAndroid, Platform } from "react-native";

export interface BlePermissionsState {
  isGranted: boolean;
  isLoading: boolean;
  error: string | null;
}

export const useBlePermissions = () => {
  const [state, setState] = useState<BlePermissionsState>({
    isGranted: false,
    isLoading: true,
    error: null,
  });

  const requestPermissions = async () => {
    try {
      setState((prev) => ({ ...prev, isLoading: true, error: null }));

      if (Platform.OS === "android") {
        // Request all necessary Bluetooth permissions for Android
        const granted = await PermissionsAndroid.requestMultiple([
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
          PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
        ]);

        const allGranted = Object.values(granted).every(
          (permission) => permission === PermissionsAndroid.RESULTS.GRANTED
        );

        setState((prev) => ({
          ...prev,
          isGranted: allGranted,
          isLoading: false,
          error: allGranted ? null : "Bluetooth permissions not granted",
        }));
      } else {
        // For iOS, permissions are handled automatically
        setState((prev) => ({
          ...prev,
          isGranted: true,
          isLoading: false,
          error: null,
        }));
      }
    } catch (error) {
      console.error("BLE Permission Error:", error);
      setState((prev) => ({
        ...prev,
        isLoading: false,
        error:
          error instanceof Error ? error.message : "Unknown error occurred",
      }));
    }
  };

  const openBluetoothSettings = () => {
    if (Platform.OS === "ios") {
      Linking.openURL("App-Prefs:Bluetooth");
    } else {
      Linking.openSettings();
    }
  };

  const showPermissionAlert = () => {
    Alert.alert(
      "Bluetooth Permission Required",
      "This app needs Bluetooth permissions to connect to devices. Please grant the necessary permissions.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Open Settings", onPress: openBluetoothSettings },
        { text: "Try Again", onPress: requestPermissions },
      ]
    );
  };

  useEffect(() => {
    requestPermissions();
  }, []);

  return {
    ...state,
    requestPermissions,
    openBluetoothSettings,
    showPermissionAlert,
  };
};

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useBlePermissions } from '@/hooks/use-ble-permissions';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import { BleManager, Characteristic, Device } from 'react-native-ble-plx';

// UUIDs matching your Python peripheral
const SERVICE_UUID = '0000abcd-0000-1000-8000-00805f9b34fb';
const CHAR_UUID = '00001234-0000-1000-8000-00805f9b34fb';

// Add this helper function at the top of your file, after imports
const encodeString = (str: string): string => {
  // Convert string to base64 using btoa (available in React Native)
  return btoa(unescape(encodeURIComponent(str)));
};

const decodeString = (base64: string): string => {
  // Convert base64 back to string using atob
  return decodeURIComponent(escape(atob(base64)));
};

export default function HomeScreen() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState<Device | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [characteristic, setCharacteristic] = useState<Characteristic | null>(null);
  const [message, setMessage] = useState('');
  const [receivedMessages, setReceivedMessages] = useState<string[]>([]);
  const monitorSubscriptionRef = useRef<{ remove: () => void } | null>(null);
  const lastReceivedValueRef = useRef<string | null>(null);
  const lastReceivedTimeRef = useRef<number>(0);
  const [manager] = useState(() => new BleManager());
  const [directAddress, setDirectAddress] = useState('90:DD:5D:F0:EB:75'); // Your device MAC address
  const [targetDeviceName, setTargetDeviceName] = useState('raspberrypi');
  const [targetDeviceId, setTargetDeviceId] = useState('');
  const [scanTimeoutId, setScanTimeoutId] = useState<ReturnType<typeof setTimeout> | null>(null);
  const deviceFoundRef = useRef(false);

  const { isGranted, showPermissionAlert } = useBlePermissions();

  // Unified function to set up characteristic monitoring
  const setupCharacteristicMonitor = (characteristic: Characteristic) => {
    // Cancel any existing monitor
    if (monitorSubscriptionRef.current) {
      monitorSubscriptionRef.current.remove();
      monitorSubscriptionRef.current = null;
    }

    // Set up notifications to receive echo messages
    const subscription = characteristic.monitor((error, char) => {
      if (error) {
        console.error('Notification error:', error);
        return;
      }
      if (char && char.value) {
        try {
          const receivedMessage = decodeString(char.value);
          const now = Date.now();

          // Deduplicate: ignore if same message received within 100ms
          if (receivedMessage === lastReceivedValueRef.current &&
            (now - lastReceivedTimeRef.current) < 100) {
            console.log('📩 Duplicate message ignored:', receivedMessage);
            return;
          }

          lastReceivedValueRef.current = receivedMessage;
          lastReceivedTimeRef.current = now;
          console.log('📩 Received:', receivedMessage);
          setReceivedMessages(prev => [...prev, receivedMessage]);
        } catch (error) {
          console.error('Error decoding message:', error);
        }
      }
    });

    monitorSubscriptionRef.current = subscription;
    return subscription;
  };

  const startScan = () => {
    if (!isGranted) {
      showPermissionAlert();
      return;
    }

    setIsScanning(true);
    setDevices([]);

    manager.startDeviceScan(null, null, (error, device) => {
      if (error) {
        console.error('Scan error:', error);
        setIsScanning(false);
        return;
      }

      if (device && device.name) {
        setDevices(prevDevices => {
          // Avoid duplicates
          const exists = prevDevices.find(d => d.id === device.id);
          if (exists) return prevDevices;
          return [...prevDevices, device];
        });
      }
    });

    // Stop scanning after 10 seconds
    setTimeout(() => {
      manager.stopDeviceScan();
      setIsScanning(false);
    }, 10000);
  };

  const stopScan = () => {
    manager.stopDeviceScan();
    setIsScanning(false);
    if (scanTimeoutId) {
      clearTimeout(scanTimeoutId);
      setScanTimeoutId(null);
    }
  };

  const selectDevice = (device: Device) => {
    setSelectedDevice(device);
    Alert.alert(
      'Device Selected',
      `Selected: ${device.name || 'Unknown Device'}\nID: ${device.id}`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Connect', onPress: () => connectToDevice(device) }
      ]
    );
  };

  const connectToDevice = async (device: Device) => {
    try {
      console.log('Connecting to:', device.name, device.id);
      const connectedDevice = await device.connect();
      await connectedDevice.discoverAllServicesAndCharacteristics();

      // Find our service and characteristic
      const services = await connectedDevice.services();
      const targetService = services.find(s => s.uuid.toLowerCase() === SERVICE_UUID.toLowerCase());

      if (targetService) {
        const characteristics = await targetService.characteristics();
        const targetCharacteristic = characteristics.find(c => c.uuid.toLowerCase() === CHAR_UUID.toLowerCase());

        if (targetCharacteristic) {
          setCharacteristic(targetCharacteristic);
          setupCharacteristicMonitor(targetCharacteristic);
        }
      }

      setIsConnected(true);
      Alert.alert('Success!', `Connected to ${device.name || 'Unknown Device'}`);

      // Set up disconnect handler
      connectedDevice.onDisconnected(() => {
        console.log('Device disconnected');
        if (monitorSubscriptionRef.current) {
          monitorSubscriptionRef.current.remove();
          monitorSubscriptionRef.current = null;
        }
        lastReceivedValueRef.current = null;
        lastReceivedTimeRef.current = 0;
        setIsConnected(false);
        setSelectedDevice(null);
        setCharacteristic(null);
        setReceivedMessages([]);
      });

    } catch (error) {
      console.error('Connection error:', error);
      Alert.alert('Connection Failed', 'Could not connect to the device');
    }
  };

  const connectDirectly = async () => {
    if (!isGranted) {
      showPermissionAlert();
      return;
    }

    try {
      // Cancel any existing monitor
      if (monitorSubscriptionRef.current) {
        monitorSubscriptionRef.current.remove();
        monitorSubscriptionRef.current = null;
      }

      console.log('Connecting directly to:', directAddress);

      // Connect directly to the device by MAC address
      const device = await manager.connectToDevice(directAddress);

      // Discover services
      await device.discoverAllServicesAndCharacteristics();

      // Find your service
      const services = await device.services();
      const service = services.find(s => s.uuid.toLowerCase() === SERVICE_UUID.toLowerCase());

      if (!service) {
        throw new Error('Target service not found');
      }

      // Find your characteristic
      const characteristics = await service.characteristics();
      const characteristic = characteristics.find(c =>
        c.uuid.toLowerCase() === CHAR_UUID.toLowerCase()
      );

      if (!characteristic) {
        throw new Error('Target characteristic not found');
      }

      setCharacteristic(characteristic);
      setSelectedDevice(device);
      setupCharacteristicMonitor(characteristic);

      setIsConnected(true);
      Alert.alert('Success!', `Connected directly to ${directAddress}`);

      // Set up disconnect handler
      device.onDisconnected(() => {
        console.log('Device disconnected');
        if (monitorSubscriptionRef.current) {
          monitorSubscriptionRef.current.remove();
          monitorSubscriptionRef.current = null;
        }
        lastReceivedValueRef.current = null;
        lastReceivedTimeRef.current = 0;
        setIsConnected(false);
        setSelectedDevice(null);
        setCharacteristic(null);
        setReceivedMessages([]);
      });

    } catch (error) {
      console.error('Direct connection error:', error);
      Alert.alert('Connection Failed', `Could not connect to ${directAddress}`);
    }
  };

  const startTargetedScan = () => {
    if (!isGranted) {
      showPermissionAlert();
      return;
    }

    // Clear any existing timeout
    if (scanTimeoutId) {
      clearTimeout(scanTimeoutId);
      setScanTimeoutId(null);
    }

    deviceFoundRef.current = false;
    setIsScanning(true);
    setDevices([]);
    setIsConnecting(false);

    manager.startDeviceScan(null, null, (error, device) => {
      if (error) {
        console.error('Scan error:', error);
        setIsScanning(false);
        if (scanTimeoutId) {
          clearTimeout(scanTimeoutId);
          setScanTimeoutId(null);
        }
        return;
      }

      // Look for your specific device by name or ID (case-insensitive)
      if (device && (
        (targetDeviceName && device.name && device.name.toLowerCase() === targetDeviceName.toLowerCase()) ||
        (targetDeviceId && (device.id === targetDeviceId || device.id.toLowerCase() === targetDeviceId.toLowerCase()))
      )) {
        console.log('Found target device:', device);
        deviceFoundRef.current = true;
        manager.stopDeviceScan();
        setIsScanning(false);

        // Clear the timeout since we found the device
        if (scanTimeoutId) {
          clearTimeout(scanTimeoutId);
          setScanTimeoutId(null);
        }

        // Set connecting state immediately to prevent timeout from showing error
        setIsConnecting(true);

        // Automatically connect to the found device
        connectToFoundDevice(device);
      }
    });

    // Stop scanning after 15 seconds if device not found
    const timeoutId = setTimeout(() => {
      manager.stopDeviceScan();
      setIsScanning(false);
      // Only show error if device was never found and we're not connected/connecting
      if (!deviceFoundRef.current && !isConnected && !isConnecting) {
        const searchCriteria = targetDeviceName || targetDeviceId || 'target device';
        Alert.alert('Device Not Found', `Could not find ${searchCriteria}. Make sure your Raspberry Pi is powered on and advertising.`);
      }
      setScanTimeoutId(null);
    }, 15000);
    setScanTimeoutId(timeoutId);
  };

  const connectToFoundDevice = async (device: Device) => {
    // Prevent multiple simultaneous connection attempts
    if (isConnecting || isConnected) {
      console.log('Connection already in progress or connected');
      return;
    }

    try {
      console.log('Connecting to found device:', device.name, device.id);

      // Connect to the device with timeout
      const connectionPromise = device.connect();
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Connection timeout after 10 seconds')), 10000)
      );

      const connectedDevice = await Promise.race([connectionPromise, timeoutPromise]);

      // Discover services with timeout
      const discoveryPromise = connectedDevice.discoverAllServicesAndCharacteristics();
      const discoveryTimeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Service discovery timeout')), 10000)
      );

      await Promise.race([discoveryPromise, discoveryTimeout]);

      // Find your service
      const services = await device.services();
      const service = services.find(s =>
        s.uuid.toLowerCase() === SERVICE_UUID.toLowerCase()
      );

      if (service) {
        console.log('Found your service!');

        // Find your characteristic
        const characteristics = await service.characteristics();
        const characteristic = characteristics.find(c =>
          c.uuid.toLowerCase() === CHAR_UUID.toLowerCase()
        );

        if (characteristic) {
          setCharacteristic(characteristic);
          setupCharacteristicMonitor(characteristic);

          setSelectedDevice(device);
          setIsConnected(true);
          setIsConnecting(false);
          Alert.alert('Success!', `Connected to ${device.name || 'Unknown Device'}`);

          // Set up disconnect handler
          device.onDisconnected(() => {
            console.log('Device disconnected');
            if (monitorSubscriptionRef.current) {
              monitorSubscriptionRef.current.remove();
              monitorSubscriptionRef.current = null;
            }
            setIsConnected(false);
            setIsConnecting(false);
            setSelectedDevice(null);
            setCharacteristic(null);
            setReceivedMessages([]);
          });
        } else {
          await device.cancelConnection();
          throw new Error(`Characteristic ${CHAR_UUID} not found on device`);
        }
      } else {
        await device.cancelConnection();
        throw new Error(`Service ${SERVICE_UUID} not found on device`);
      }

    } catch (error) {
      console.error('Connection error:', error);
      setIsConnecting(false);

      let errorMessage = 'Could not connect to Raspberry Pi.';
      if (error instanceof Error) {
        if (error.message.includes('timeout')) {
          errorMessage = 'Connection timed out. Make sure your Raspberry Pi is nearby and powered on.';
        } else if (error.message.includes('Service')) {
          errorMessage = 'Service not found. Make sure your Raspberry Pi is running the correct BLE service.';
        } else if (error.message.includes('Characteristic')) {
          errorMessage = 'Characteristic not found. Check your Raspberry Pi BLE configuration.';
        } else {
          errorMessage = `Connection failed: ${error.message}`;
        }
      }

      Alert.alert('Connection Failed', errorMessage);
    }
  };

  const sendMessage = async (text: string) => {
    if (!characteristic) {
      Alert.alert('Not Connected', 'Please connect to a device first');
      return;
    }

    try {
      // Convert string to base64 using our helper function
      const data = encodeString(text);
      await characteristic.writeWithResponse(data);
      console.log(`📤 Sent: ${text}`);
      setMessage(''); // Clear input after sending
    } catch (error) {
      console.error('❌ Error sending message:', error);
      Alert.alert('Send Error', 'Failed to send message');
    }
  };

  const sendHello = () => {
    sendMessage('hello');
  };

  const renderDevice = ({ item }: { item: Device }) => (
    <TouchableOpacity
      style={[
        styles.deviceItem,
        selectedDevice?.id === item.id && styles.selectedDevice
      ]}
      onPress={() => selectDevice(item)}
    >
      <View style={styles.deviceInfo}>
        <ThemedText style={styles.deviceName}>
          {item.name || 'Unknown Device'}
        </ThemedText>
        <ThemedText style={styles.deviceId}>
          ID: {item.id}
        </ThemedText>
        <ThemedText style={styles.deviceRssi}>
          Signal: {item.rssi} dBm
        </ThemedText>
      </View>
      <Ionicons
        name="chevron-forward"
        size={20}
        color={selectedDevice?.id === item.id ? "#007AFF" : "#999"}
      />
    </TouchableOpacity>
  );

  useEffect(() => {
    return () => {
      manager.destroy();
    };
  }, []);

  return (
    <ThemedView style={styles.container}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={true}
      >
        <ThemedText type="title" style={styles.title}>BLE Device Scanner</ThemedText>

        {/* Connection Status */}
        <ThemedView style={styles.statusContainer}>
          <ThemedText style={styles.statusText}>
            Status: {isConnected ? '🟢 Connected' : '🔴 Disconnected'}
          </ThemedText>
        </ThemedView>

        {/* Target Device Settings */}
        <ThemedView style={styles.targetContainer}>
          <ThemedText style={styles.sectionTitle}>Target Device:</ThemedText>
          <View style={styles.targetRow}>
            <TextInput
              style={styles.targetInput}
              value={targetDeviceName}
              onChangeText={setTargetDeviceName}
              placeholder="Raspberry Pi device name (e.g., raspberrypi)"
              placeholderTextColor="#999"
            />
          </View>
          <View style={styles.targetRow}>
            <TextInput
              style={styles.targetInput}
              value={targetDeviceId}
              onChangeText={setTargetDeviceId}
              placeholder="Device ID (e.g., 2C:CF:67:52:F8:59)"
              placeholderTextColor="#999"
            />
          </View>
        </ThemedView>

        {/* Scan Controls */}
        <ThemedView style={styles.controlsContainer}>
          {!isScanning ? (
            <TouchableOpacity style={styles.scanButton} onPress={startTargetedScan}>
              <Ionicons name="search" size={20} color="white" />
              <ThemedText style={styles.scanButtonText}>Find & Connect to Raspberry Pi</ThemedText>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.stopButton} onPress={stopScan}>
              <Ionicons name="stop" size={20} color="white" />
              <ThemedText style={styles.stopButtonText}>Stop Scan</ThemedText>
            </TouchableOpacity>
          )}
        </ThemedView>

        {/* Direct Connection (keep existing) */}
        <ThemedView style={styles.directConnectionContainer}>
          <ThemedText style={styles.sectionTitle}>Or Connect Directly:</ThemedText>
          <View style={styles.directConnectionRow}>
            <TextInput
              style={styles.addressInput}
              value={directAddress}
              onChangeText={setDirectAddress}
              placeholder="Enter MAC address"
              placeholderTextColor="#999"
            />
            <TouchableOpacity
              style={styles.connectDirectButton}
              onPress={connectDirectly}
              disabled={isConnected}
            >
              <Ionicons name="link" size={20} color="white" />
              <ThemedText style={styles.connectDirectButtonText}>Connect</ThemedText>
            </TouchableOpacity>
          </View>
        </ThemedView>

        {/* Quick Send Buttons */}
        {isConnected && (
          <ThemedView style={styles.quickSendContainer}>
            <ThemedText style={styles.sectionTitle}>Quick Send:</ThemedText>
            <View style={styles.quickButtons}>
              <TouchableOpacity style={styles.quickButton} onPress={sendHello}>
                <ThemedText style={styles.quickButtonText}>Send "hello"</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.quickButton}
                onPress={() => sendMessage('test')}
              >
                <ThemedText style={styles.quickButtonText}>Send "test"</ThemedText>
              </TouchableOpacity>
            </View>
          </ThemedView>
        )}

        {/* Custom Message Input */}
        {isConnected && (
          <ThemedView style={styles.messageContainer}>
            <ThemedText style={styles.sectionTitle}>Custom Message:</ThemedText>
            <View style={styles.inputRow}>
              <TextInput
                style={styles.textInput}
                value={message}
                onChangeText={setMessage}
                placeholder="Type your message..."
                placeholderTextColor="#999"
              />
              <TouchableOpacity
                style={styles.sendButton}
                onPress={() => sendMessage(message)}
                disabled={!message.trim()}
              >
                <Ionicons name="send" size={20} color="white" />
              </TouchableOpacity>
            </View>
          </ThemedView>
        )}

        {/* Status */}
        <ThemedView style={styles.scanStatusContainer}>
          <ThemedText style={styles.scanStatusText}>
            {isScanning ? `🔍 Looking for ${targetDeviceName}...` : '📱 Ready to scan'}
          </ThemedText>
          <ThemedText style={styles.countText}>
            Found: {devices.length} devices
          </ThemedText>
        </ThemedView>

        {/* Device List (optional - shows all found devices) */}
        {devices.length > 0 && (
          <ThemedView style={styles.listContainer}>
            <ThemedText style={styles.sectionTitle}>All Found Devices:</ThemedText>
            {devices.map((device) => renderDevice({ item: device }))}
          </ThemedView>
        )}

        {/* Received Messages */}
        {receivedMessages.length > 0 && (
          <ThemedView style={styles.messagesContainer}>
            <ThemedText style={styles.sectionTitle}>Received Messages:</ThemedText>
            {receivedMessages.map((msg, index) => (
              <ThemedText key={index} style={styles.messageText}>
                📩 {msg}
              </ThemedText>
            ))}
          </ThemedView>
        )}
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
  },
  title: {
    marginBottom: 20,
    textAlign: 'center',
  },
  statusContainer: {
    marginBottom: 15,
    alignItems: 'center',
  },
  statusText: {
    fontSize: 16,
    fontWeight: '600',
  },
  controlsContainer: {
    marginBottom: 20,
    alignItems: 'center',
  },
  scanButton: {
    backgroundColor: '#34C759',
    padding: 15,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 150,
  },
  scanButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  stopButton: {
    backgroundColor: '#FF3B30',
    padding: 15,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 150,
  },
  stopButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  quickSendContainer: {
    marginBottom: 20,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 10,
  },
  quickButtons: {
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  quickButton: {
    backgroundColor: '#007AFF',
    padding: 12,
    borderRadius: 8,
    minWidth: 120,
    alignItems: 'center',
  },
  quickButtonText: {
    color: 'white',
    fontSize: 14,
    fontWeight: '600',
  },
  messageContainer: {
    marginBottom: 20,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  textInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#fff',
    marginRight: 10,
  },
  sendButton: {
    backgroundColor: '#007AFF',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 50,
  },
  scanStatusContainer: {
    marginBottom: 15,
    alignItems: 'center',
  },
  scanStatusText: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 5,
  },
  countText: {
    fontSize: 12,
    color: '#666',
  },
  listContainer: {
    marginBottom: 20,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 50,
  },
  emptyText: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    marginTop: 15,
  },
  deviceItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 15,
    marginBottom: 10,
    backgroundColor: '#f8f8f8',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  selectedDevice: {
    backgroundColor: '#e8f4fd',
    borderColor: '#007AFF',
    borderWidth: 2,
  },
  deviceInfo: {
    flex: 1,
  },
  deviceName: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  deviceId: {
    fontSize: 12,
    color: '#666',
    marginBottom: 2,
  },
  deviceRssi: {
    fontSize: 12,
    color: '#666',
  },
  messagesContainer: {
    marginTop: 20,
  },
  messageText: {
    fontSize: 14,
    marginBottom: 5,
    padding: 8,
    backgroundColor: '#e8f4fd',
    borderRadius: 5,
  },
  directConnectionContainer: {
    marginBottom: 20,
  },
  directConnectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  addressInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    backgroundColor: '#fff',
    marginRight: 10,
  },
  connectDirectButton: {
    backgroundColor: '#FF9500',
    padding: 12,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 100,
  },
  connectDirectButtonText: {
    color: 'white',
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 5,
  },
  targetContainer: {
    marginBottom: 20,
  },
  targetRow: {
    marginBottom: 10,
  },
  targetInput: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    backgroundColor: '#fff',
  },
});

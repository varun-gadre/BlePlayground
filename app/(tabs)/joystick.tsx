import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useBlePermissions } from '@/hooks/use-ble-permissions';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { BleManager, Characteristic, Device } from 'react-native-ble-plx';

// UUIDs matching your Python peripheral
const SERVICE_UUID = '0000abcd-0000-1000-8000-00805f9b34fb';
const CHAR_UUID = '00001234-0000-1000-8000-00805f9b34fb';

// Helper functions
const encodeString = (str: string): string => {
    return btoa(unescape(encodeURIComponent(str)));
};

const decodeString = (base64: string): string => {
    return decodeURIComponent(escape(atob(base64)));
};

export default function JoystickScreen() {
    const [selectedDevice, setSelectedDevice] = useState<Device | null>(null);
    const [isConnected, setIsConnected] = useState(false);
    const [isConnecting, setIsConnecting] = useState(false);
    const [characteristic, setCharacteristic] = useState<Characteristic | null>(null);
    const [manager] = useState(() => new BleManager());
    const [targetDeviceName, setTargetDeviceName] = useState('raspberrypi');
    const [targetDeviceId, setTargetDeviceId] = useState('');
    const [scanTimeoutId, setScanTimeoutId] = useState<ReturnType<typeof setTimeout> | null>(null);
    const deviceFoundRef = useRef(false);
    const monitorSubscriptionRef = useRef<{ remove: () => void } | null>(null);
    const lastReceivedValueRef = useRef<string | null>(null);
    const lastReceivedTimeRef = useRef<number>(0);

    // Joystick state
    const [linValue, setLinValue] = useState(0.0);
    const [angValue, setAngValue] = useState(0.0);
    const [activeDirection, setActiveDirection] = useState<string | null>(null);
    const sendIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const { isGranted, showPermissionAlert } = useBlePermissions();

    // Unified function to set up characteristic monitoring
    const setupCharacteristicMonitor = (characteristic: Characteristic) => {
        if (monitorSubscriptionRef.current) {
            monitorSubscriptionRef.current.remove();
            monitorSubscriptionRef.current = null;
        }

        const subscription = characteristic.monitor((error, char) => {
            if (error) {
                console.error('Notification error:', error);
                return;
            }
            if (char && char.value) {
                try {
                    const receivedMessage = decodeString(char.value);
                    const now = Date.now();

                    if (receivedMessage === lastReceivedValueRef.current &&
                        (now - lastReceivedTimeRef.current) < 100) {
                        return;
                    }

                    lastReceivedValueRef.current = receivedMessage;
                    lastReceivedTimeRef.current = now;
                    console.log('📩 Received:', receivedMessage);
                } catch (error) {
                    console.error('Error decoding message:', error);
                }
            }
        });

        monitorSubscriptionRef.current = subscription;
        return subscription;
    };

    const startTargetedScan = () => {
        if (!isGranted) {
            showPermissionAlert();
            return;
        }

        if (scanTimeoutId) {
            clearTimeout(scanTimeoutId);
            setScanTimeoutId(null);
        }

        deviceFoundRef.current = false;
        setIsConnecting(false);

        manager.startDeviceScan(null, null, (error, device) => {
            if (error) {
                console.error('Scan error:', error);
                if (scanTimeoutId) {
                    clearTimeout(scanTimeoutId);
                    setScanTimeoutId(null);
                }
                return;
            }

            if (device && (
                (targetDeviceName && device.name && device.name.toLowerCase() === targetDeviceName.toLowerCase()) ||
                (targetDeviceId && (device.id === targetDeviceId || device.id.toLowerCase() === targetDeviceId.toLowerCase()))
            )) {
                console.log('Found target device:', device);
                deviceFoundRef.current = true;
                manager.stopDeviceScan();

                if (scanTimeoutId) {
                    clearTimeout(scanTimeoutId);
                    setScanTimeoutId(null);
                }

                setIsConnecting(true);
                connectToFoundDevice(device);
            }
        });

        const timeoutId = setTimeout(() => {
            manager.stopDeviceScan();
            if (!deviceFoundRef.current && !isConnected && !isConnecting) {
                const searchCriteria = targetDeviceName || targetDeviceId || 'target device';
                Alert.alert('Device Not Found', `Could not find ${searchCriteria}. Make sure your Raspberry Pi is powered on and advertising.`);
            }
            setScanTimeoutId(null);
        }, 15000);
        setScanTimeoutId(timeoutId);
    };

    const connectToFoundDevice = async (device: Device) => {
        if (isConnecting || isConnected) {
            return;
        }

        setIsConnecting(true);

        try {
            console.log('Connecting to found device:', device.name, device.id);

            const connectionPromise = device.connect();
            const timeoutPromise = new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('Connection timeout after 10 seconds')), 10000)
            );

            const connectedDevice = await Promise.race([connectionPromise, timeoutPromise]);

            const discoveryPromise = connectedDevice.discoverAllServicesAndCharacteristics();
            const discoveryTimeout = new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('Service discovery timeout')), 10000)
            );

            await Promise.race([discoveryPromise, discoveryTimeout]);

            const services = await device.services();
            const service = services.find(s =>
                s.uuid.toLowerCase() === SERVICE_UUID.toLowerCase()
            );

            if (service) {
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

                    device.onDisconnected(() => {
                        console.log('Device disconnected');
                        if (monitorSubscriptionRef.current) {
                            monitorSubscriptionRef.current.remove();
                            monitorSubscriptionRef.current = null;
                        }
                        lastReceivedValueRef.current = null;
                        lastReceivedTimeRef.current = 0;
                        setIsConnected(false);
                        setIsConnecting(false);
                        setSelectedDevice(null);
                        setCharacteristic(null);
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
                } else {
                    errorMessage = `Connection failed: ${error.message}`;
                }
            }

            Alert.alert('Connection Failed', errorMessage);
        }
    };

    const sendJoystickMessage = async (lin: number, ang: number) => {
        if (!characteristic) {
            return;
        }

        try {
            const message = JSON.stringify({ lin, ang });
            const data = encodeString(message);
            await characteristic.writeWithResponse(data);
            console.log(`📤 Sent: ${message}`);
        } catch (error) {
            console.error('❌ Error sending message:', error);
        }
    };

    const handleDpadPress = (direction: string) => {
        if (!isConnected) return;

        // Clear any existing interval
        if (sendIntervalRef.current) {
            clearInterval(sendIntervalRef.current);
            sendIntervalRef.current = null;
        }

        let lin = 0.0;
        let ang = 0.0;

        switch (direction) {
            case 'up':
                lin = 12.0;
                ang = 0.0;
                break;
            case 'down':
                lin = -12.0;
                ang = 0.0;
                break;
            case 'left':
                lin = 0.0;
                ang = 3.0;
                break;
            case 'right':
                lin = 0.0;
                ang = -3.0;
                break;
            case 'up-left':
                lin = 12.0;
                ang = 3.0;
                break;
            case 'up-right':
                lin = 12.0;
                ang = -3.0;
                break;
            case 'down-left':
                lin = -12.0;
                ang = 3.0;
                break;
            case 'down-right':
                lin = -12.0;
                ang = -3.0;
                break;
            case 'center':
                lin = 0.0;
                ang = 0.0;
                break;
        }

        setLinValue(lin);
        setAngValue(ang);
        setActiveDirection(direction);

        // Send immediately
        sendJoystickMessage(lin, ang);

        // Set up interval to continuously send while pressed (every 100ms)
        sendIntervalRef.current = setInterval(() => {
            sendJoystickMessage(lin, ang);
        }, 100);
    };

    const handleDpadRelease = () => {
        if (!isConnected) return;

        // Clear the interval
        if (sendIntervalRef.current) {
            clearInterval(sendIntervalRef.current);
            sendIntervalRef.current = null;
        }

        setActiveDirection(null);
        setLinValue(0.0);
        setAngValue(0.0);
        sendJoystickMessage(0.0, 0.0);
    };

    useEffect(() => {
        return () => {
            // Cleanup interval on unmount
            if (sendIntervalRef.current) {
                clearInterval(sendIntervalRef.current);
            }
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
                <ThemedText type="title" style={styles.title}>Joystick Control</ThemedText>

                {/* Connection Status */}
                <ThemedView style={styles.statusContainer}>
                    <ThemedText style={styles.statusText}>
                        Status: {isConnected ? '🟢 Connected' : '🔴 Disconnected'}
                    </ThemedText>
                </ThemedView>

                {/* Connect Button */}
                {!isConnected && !isConnecting && (
                    <TouchableOpacity style={styles.connectButton} onPress={startTargetedScan}>
                        <Ionicons name="bluetooth" size={20} color="white" />
                        <ThemedText style={styles.connectButtonText}>Connect to Raspberry Pi</ThemedText>
                    </TouchableOpacity>
                )}

                {isConnecting && (
                    <ThemedView style={styles.connectingContainer}>
                        <ThemedText style={styles.connectingText}>Connecting...</ThemedText>
                    </ThemedView>
                )}

                {/* Joystick/Dpad */}
                {isConnected && (
                    <ThemedView style={styles.joystickContainer}>
                        <ThemedText style={styles.sectionTitle}>D-Pad Control</ThemedText>

                        {/* Current Values Display */}
                        <ThemedView style={styles.valuesContainer}>
                            <ThemedText style={styles.valueText}>lin: {linValue.toFixed(1)}</ThemedText>
                            <ThemedText style={styles.valueText}>ang: {angValue.toFixed(1)}</ThemedText>
                        </ThemedView>

                        {/* D-Pad */}
                        <View style={styles.dpadContainer}>
                            {/* Top Row */}
                            <View style={styles.dpadRow}>
                                <TouchableOpacity
                                    style={[styles.dpadButton, styles.dpadButtonCorner, activeDirection === 'up-left' && styles.dpadButtonActive]}
                                    onPressIn={() => handleDpadPress('up-left')}
                                    onPressOut={handleDpadRelease}
                                >
                                    <Ionicons name="arrow-up" size={16} color={activeDirection === 'up-left' ? '#007AFF' : '#666'} />
                                    <Ionicons name="arrow-back" size={16} color={activeDirection === 'up-left' ? '#007AFF' : '#666'} />
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[styles.dpadButton, activeDirection === 'up' && styles.dpadButtonActive]}
                                    onPressIn={() => handleDpadPress('up')}
                                    onPressOut={handleDpadRelease}
                                >
                                    <Ionicons name="arrow-up" size={24} color={activeDirection === 'up' ? '#007AFF' : '#666'} />
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[styles.dpadButton, styles.dpadButtonCorner, activeDirection === 'up-right' && styles.dpadButtonActive]}
                                    onPressIn={() => handleDpadPress('up-right')}
                                    onPressOut={handleDpadRelease}
                                >
                                    <Ionicons name="arrow-up" size={16} color={activeDirection === 'up-right' ? '#007AFF' : '#666'} />
                                    <Ionicons name="arrow-forward" size={16} color={activeDirection === 'up-right' ? '#007AFF' : '#666'} />
                                </TouchableOpacity>
                            </View>

                            {/* Middle Row */}
                            <View style={styles.dpadRow}>
                                <TouchableOpacity
                                    style={[styles.dpadButton, activeDirection === 'left' && styles.dpadButtonActive]}
                                    onPressIn={() => handleDpadPress('left')}
                                    onPressOut={handleDpadRelease}
                                >
                                    <Ionicons name="arrow-back" size={24} color={activeDirection === 'left' ? '#007AFF' : '#666'} />
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[styles.dpadButton, styles.dpadButtonCenter, activeDirection === 'center' && styles.dpadButtonActive]}
                                    onPressIn={() => handleDpadPress('center')}
                                    onPressOut={handleDpadRelease}
                                >
                                    <Ionicons name="stop" size={20} color={activeDirection === 'center' ? '#007AFF' : '#666'} />
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[styles.dpadButton, activeDirection === 'right' && styles.dpadButtonActive]}
                                    onPressIn={() => handleDpadPress('right')}
                                    onPressOut={handleDpadRelease}
                                >
                                    <Ionicons name="arrow-forward" size={24} color={activeDirection === 'right' ? '#007AFF' : '#666'} />
                                </TouchableOpacity>
                            </View>

                            {/* Bottom Row */}
                            <View style={styles.dpadRow}>
                                <TouchableOpacity
                                    style={[styles.dpadButton, styles.dpadButtonCorner, activeDirection === 'down-left' && styles.dpadButtonActive]}
                                    onPressIn={() => handleDpadPress('down-left')}
                                    onPressOut={handleDpadRelease}
                                >
                                    <Ionicons name="arrow-down" size={16} color={activeDirection === 'down-left' ? '#007AFF' : '#666'} />
                                    <Ionicons name="arrow-back" size={16} color={activeDirection === 'down-left' ? '#007AFF' : '#666'} />
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[styles.dpadButton, activeDirection === 'down' && styles.dpadButtonActive]}
                                    onPressIn={() => handleDpadPress('down')}
                                    onPressOut={handleDpadRelease}
                                >
                                    <Ionicons name="arrow-down" size={24} color={activeDirection === 'down' ? '#007AFF' : '#666'} />
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[styles.dpadButton, styles.dpadButtonCorner, activeDirection === 'down-right' && styles.dpadButtonActive]}
                                    onPressIn={() => handleDpadPress('down-right')}
                                    onPressOut={handleDpadRelease}
                                >
                                    <Ionicons name="arrow-down" size={16} color={activeDirection === 'down-right' ? '#007AFF' : '#666'} />
                                    <Ionicons name="arrow-forward" size={16} color={activeDirection === 'down-right' ? '#007AFF' : '#666'} />
                                </TouchableOpacity>
                            </View>
                        </View>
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
    connectButton: {
        backgroundColor: '#34C759',
        padding: 15,
        borderRadius: 10,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 20,
    },
    connectButtonText: {
        color: 'white',
        fontSize: 16,
        fontWeight: '600',
        marginLeft: 8,
    },
    connectingContainer: {
        marginBottom: 20,
        alignItems: 'center',
    },
    connectingText: {
        fontSize: 14,
        color: '#666',
    },
    joystickContainer: {
        marginTop: 20,
        alignItems: 'center',
    },
    sectionTitle: {
        fontSize: 18,
        fontWeight: '600',
        marginBottom: 20,
    },
    valuesContainer: {
        flexDirection: 'row',
        justifyContent: 'space-around',
        width: '100%',
        marginBottom: 30,
        padding: 15,
        backgroundColor: '#f8f8f8',
        borderRadius: 10,
    },
    valueText: {
        fontSize: 16,
        fontWeight: '600',
        fontFamily: 'monospace',
    },
    dpadContainer: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    dpadRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
    },
    dpadButton: {
        width: 70,
        height: 70,
        margin: 5,
        backgroundColor: '#f0f0f0',
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: '#ddd',
    },
    dpadButtonCorner: {
        flexDirection: 'row',
        gap: 2,
    },
    dpadButtonCenter: {
        width: 70,
        height: 70,
    },
    dpadButtonActive: {
        backgroundColor: '#e8f4fd',
        borderColor: '#007AFF',
        borderWidth: 3,
    },
});


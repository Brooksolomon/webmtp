export type Bytes = Uint8Array<ArrayBuffer>;

type UsbManagerEvent = 'connected' | 'disconnected';

// Still Image class, subclass 1, protocol 1 is the standard MTP/PTP interface.
const MTP_CLASS = 6;
const MTP_SUBCLASS = 1;
const MTP_PROTOCOL = 1;
const VENDOR_CLASS = 0xFF;
const ADB_SUBCLASS = 0x42;

// MTP class-specific control requests (USB Still Image Capture Device Definition).
const REQUEST_CANCEL = 0x64;
const REQUEST_GET_DEVICE_STATUS = 0x67;
const CANCEL_REQUEST_CODE = 0x4001;

/** The phone is attached but not in "File transfer" mode, so it offers no MTP interface. */
export class NoMtpInterfaceError extends Error {
    constructor(readonly deviceName: string) {
        super('Your phone is not in File transfer mode. Unlock it, tap the USB notification and choose "File transfer".');
        this.name = 'NoMtpInterfaceError';
    }
}

/** Another app on this computer holds the phone's MTP interface. */
export class DeviceBusyError extends Error {
    constructor() {
        super('Another app is using your phone. Quit Photos, Image Capture, Preview, Android File Transfer, OpenMTP and Android Studio, then unplug the phone, plug it back in and try again.');
        this.name = 'DeviceBusyError';
    }
}

export type AutoConnectResult =
    | { status: 'connected' }
    | { status: 'not-file-transfer'; deviceName: string }
    | { status: 'busy' }
    | { status: 'none' };

interface MtpEndpoints {
    interfaceNumber: number;
    endpointIn: number;
    endpointOut: number;
    inPacketSize: number;
    outPacketSize: number;
}

export class UsbManager {
    private device: USBDevice | null = null;
    private interfaceNumber = -1;
    private endpointIn = -1;
    private endpointOut = -1;
    private inPacketSize = 512;
    private outPacketSize = 512;
    private unplugListenerAttached = false;
    private listeners: Record<UsbManagerEvent, Set<() => void>> = {
        connected: new Set(),
        disconnected: new Set(),
    };

    static get isSupported(): boolean {
        return typeof navigator !== 'undefined' && 'usb' in navigator;
    }

    get isConnected(): boolean {
        return this.device !== null && this.device.opened;
    }

    get deviceName(): string {
        return this.device?.productName || 'Unknown Device';
    }

    /** Max packet size of the bulk OUT endpoint. */
    get packetSizeOut(): number {
        return this.outPacketSize;
    }

    on(event: UsbManagerEvent, listener: () => void): void {
        this.listeners[event].add(listener);
    }

    off(event: UsbManagerEvent, listener: () => void): void {
        this.listeners[event].delete(listener);
    }

    private emit(event: UsbManagerEvent): void {
        this.listeners[event].forEach(listener => listener());
    }

    /** Opens the browser's device chooser. Must be called from a user gesture. */
    async requestDevice(): Promise<void> {
        if (!UsbManager.isSupported) {
            throw new Error('WebUSB is not supported in this browser. Use Chrome, Edge or Opera.');
        }
        const device = await navigator.usb.requestDevice({
            filters: [{ classCode: MTP_CLASS }, { classCode: VENDOR_CLASS }],
        });
        await this.connect(device);
    }

    /**
     * Connects to a device the user already granted, if one is plugged in.
     * When none can be used, says why, so the UI can tell the user what to do on the phone.
     */
    async autoConnect(): Promise<AutoConnectResult> {
        if (!UsbManager.isSupported) return { status: 'none' };
        let devices: USBDevice[];
        try {
            devices = await navigator.usb.getDevices();
        } catch (error) {
            console.error('Error during auto-connect:', error);
            return { status: 'none' };
        }
        let fallback: AutoConnectResult = { status: 'none' };
        for (const device of devices) {
            try {
                await this.connect(device);
                return { status: 'connected' };
            } catch (err) {
                if (err instanceof NoMtpInterfaceError && fallback.status === 'none') {
                    fallback = { status: 'not-file-transfer', deviceName: err.deviceName };
                } else if (err instanceof DeviceBusyError) {
                    fallback = { status: 'busy' };
                } else {
                    console.warn('Failed to auto-connect to device:', device.productName, err);
                }
            }
        }
        return fallback;
    }

    async connect(device: USBDevice): Promise<void> {
        this.attachUnplugListener();
        this.device = device;

        try {
            await device.open();

            if (device.configuration === null) {
                await device.selectConfiguration(1);
            }

            const endpoints = this.findMtpInterface(device);
            if (!endpoints) {
                throw new NoMtpInterfaceError(device.productName || 'Your phone');
            }
            this.interfaceNumber = endpoints.interfaceNumber;
            this.endpointIn = endpoints.endpointIn;
            this.endpointOut = endpoints.endpointOut;
            this.inPacketSize = endpoints.inPacketSize;
            this.outPacketSize = endpoints.outPacketSize;

            // macOS's photo import service can hold a phone for a moment right after it is
            // plugged in, so a failed claim gets a few more tries before it counts as busy.
            for (let attempt = 0; ; attempt++) {
                try {
                    await device.claimInterface(this.interfaceNumber);
                    break;
                } catch (err) {
                    if (attempt >= 3) {
                        console.warn('claimInterface failed:', err);
                        throw new DeviceBusyError();
                    }
                    await new Promise(resolve => setTimeout(resolve, 600 * (attempt + 1)));
                }
            }

            // Clear any stalls left over from a previous session.
            await this.clearHalts();

            this.emit('connected');
        } catch (error) {
            await this.disconnect();
            throw error;
        }
    }

    private attachUnplugListener(): void {
        if (this.unplugListenerAttached) return;
        this.unplugListenerAttached = true;
        navigator.usb.addEventListener('disconnect', (event) => {
            if (event.device !== this.device) return;
            // The device is physically gone, so there is nothing left to release or close.
            this.resetState();
            this.emit('disconnected');
        });
    }

    private resetState(): void {
        this.device = null;
        this.interfaceNumber = -1;
        this.endpointIn = -1;
        this.endpointOut = -1;
    }

    private findMtpInterface(device: USBDevice): MtpEndpoints | null {
        if (!device.configuration) return null;

        let vendorFallback: MtpEndpoints | null = null;

        for (const iface of device.configuration.interfaces) {
            const alternate = iface.alternate ?? iface.alternates[0];
            if (!alternate) continue;

            const bulkIn = alternate.endpoints.find(ep => ep.type === 'bulk' && ep.direction === 'in');
            const bulkOut = alternate.endpoints.find(ep => ep.type === 'bulk' && ep.direction === 'out');
            if (!bulkIn || !bulkOut) continue;

            const endpoints: MtpEndpoints = {
                interfaceNumber: iface.interfaceNumber,
                endpointIn: bulkIn.endpointNumber,
                endpointOut: bulkOut.endpointNumber,
                inPacketSize: bulkIn.packetSize,
                outPacketSize: bulkOut.packetSize,
            };

            const isMtp = alternate.interfaceClass === MTP_CLASS
                && alternate.interfaceSubclass === MTP_SUBCLASS
                && alternate.interfaceProtocol === MTP_PROTOCOL;
            if (isMtp) return endpoints;

            // Some phones expose MTP on a vendor-specific interface. Tell it apart from
            // other vendor interfaces (notably ADB) by its name or its interrupt endpoint.
            const hasInterruptIn = alternate.endpoints.some(ep => ep.type === 'interrupt' && ep.direction === 'in');
            const namedMtp = /mtp/i.test(alternate.interfaceName ?? '');
            const isVendorMtp = alternate.interfaceClass === VENDOR_CLASS
                && alternate.interfaceSubclass !== ADB_SUBCLASS
                && (namedMtp || hasInterruptIn);
            if (isVendorMtp && !vendorFallback) vendorFallback = endpoints;
        }

        return vendorFallback;
    }

    async clearHalts(): Promise<void> {
        if (!this.device || !this.device.opened) return;
        if (this.endpointIn === -1 || this.endpointOut === -1) return;

        try {
            await this.device.clearHalt('in', this.endpointIn);
            await this.device.clearHalt('out', this.endpointOut);
        } catch (e) {
            console.warn('Failed to clear halts:', e);
        }
    }

    async disconnect(): Promise<void> {
        const device = this.device;
        if (!device) return;

        try {
            if (device.opened) {
                if (this.interfaceNumber !== -1) {
                    await device.releaseInterface(this.interfaceNumber).catch(() => { });
                }
                await device.close();
            }
        } catch (error) {
            console.error('Error during disconnect:', error);
        }
        this.resetState();
        this.emit('disconnected');
    }

    private requireDevice(): USBDevice {
        if (!this.device || !this.device.opened) throw new Error('Device not connected');
        return this.device;
    }

    /** Rounds a read size up to a whole number of packets, as bulk IN transfers require. */
    alignIn(length: number): number {
        const size = this.inPacketSize;
        return Math.max(size, Math.ceil(length / size) * size);
    }

    async transferOut(data: BufferSource): Promise<void> {
        const device = this.requireDevice();
        const result = await device.transferOut(this.endpointOut, data);
        if (result.status !== 'ok') {
            if (result.status === 'stall') await device.clearHalt('out', this.endpointOut).catch(() => { });
            throw new Error(`USB write failed (${result.status})`);
        }
    }

    async transferIn(length: number): Promise<Bytes> {
        const device = this.requireDevice();
        const result = await device.transferIn(this.endpointIn, length);
        if (result.status === 'stall') {
            await device.clearHalt('in', this.endpointIn).catch(() => { });
            throw new Error('USB read failed (stall)');
        }
        if (result.status !== 'ok') throw new Error(`USB read failed (${result.status})`);
        const view = result.data;
        if (!view) return new Uint8Array(0);
        return new Uint8Array(view.buffer as ArrayBuffer, view.byteOffset, view.byteLength);
    }

    /** Asks the device to abandon the transaction that is currently in its data phase. */
    async sendCancelRequest(transactionId: number): Promise<void> {
        const device = this.requireDevice();
        const payload = new DataView(new ArrayBuffer(6));
        payload.setUint16(0, CANCEL_REQUEST_CODE, true);
        payload.setUint32(2, transactionId, true);
        await device.controlTransferOut({
            requestType: 'class',
            recipient: 'interface',
            request: REQUEST_CANCEL,
            value: 0,
            index: this.interfaceNumber,
        }, payload);
    }

    /** Returns the MTP response code describing the device's state (0x2001 when idle). */
    async getDeviceStatus(): Promise<number | null> {
        const device = this.requireDevice();
        const result = await device.controlTransferIn({
            requestType: 'class',
            recipient: 'interface',
            request: REQUEST_GET_DEVICE_STATUS,
            value: 0,
            index: this.interfaceNumber,
        }, 32);
        if (result.status !== 'ok' || !result.data || result.data.byteLength < 4) return null;
        return result.data.getUint16(2, true);
    }
}

export const usbManager = new UsbManager();

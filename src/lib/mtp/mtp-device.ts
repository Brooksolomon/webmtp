import { usbManager, type Bytes } from '../usb/usb-manager';
import {
    MTP_HEADER_SIZE,
    MtpContainer,
    MtpReader,
    buildCommand,
    buildDataContainer,
    encodeMtpString,
    toMtpDateTime,
    writeContainerHeader,
} from './mtp-packet';
import {
    MTP_ROOT_HANDLE,
    MTP_U32_MAX,
    MtpAssociationType,
    MtpContainerType,
    MtpObjectFormat,
    MtpObjectProperty,
    MtpOperationCode,
    MtpResponseCode,
} from './constants';
import { TransferControl, abortError, throwIfAborted } from './transfer-control';
import { getFileKind } from '@/utils/file-kind';

export interface MtpObjectInfo {
    storageId: number;
    format: number;
    protectionStatus: number;
    /** Size in bytes. Unlike the raw 32-bit MTP field, this is the real size even above 4 GB. */
    compressedSize: number;
    thumbFormat: number;
    thumbCompressedSize: number;
    thumbPixWidth: number;
    thumbPixHeight: number;
    imagePixWidth: number;
    imagePixHeight: number;
    imageBitDepth: number;
    parentHandle: number;
    associationType: number;
    associationDesc: number;
    sequenceNumber: number;
    filename: string;
    dateCreated: string;
    dateModified: string;
    keywords: string;
    handle: number;
}

export interface MtpStorageInfo {
    id: number;
    description: string;
    capacity: number;
    freeSpace: number;
}

export interface MtpDeviceInfo {
    manufacturer: string;
    model: string;
    operations: Set<number>;
}

const FRIENDLY_ERRORS: Partial<Record<number, string>> = {
    [MtpResponseCode.StoreFull]: 'the device storage is full',
    [MtpResponseCode.StoreReadOnly]: 'the storage is read-only',
    [MtpResponseCode.ObjectWriteProtected]: 'the item is write-protected',
    [MtpResponseCode.AccessDenied]: 'access denied by the device',
    [MtpResponseCode.InvalidObjectHandle]: 'the item no longer exists on the device',
    [MtpResponseCode.InvalidParentObject]: 'the destination folder no longer exists',
    [MtpResponseCode.StoreNotAvailable]: 'the storage is not available (is the phone unlocked?)',
    [MtpResponseCode.DeviceBusy]: 'the device is busy',
    [MtpResponseCode.OperationNotSupported]: 'the device does not support this operation',
    [MtpResponseCode.PartialDeletion]: 'only some items could be deleted',
    [MtpResponseCode.SessionNotOpen]: 'the session was closed by the device',
    [MtpResponseCode.GeneralError]: 'the phone refused without giving a reason',
};

export class MtpError extends Error {
    constructor(public readonly code: number, operation: number) {
        const opName = MtpOperationCode[operation] ?? `0x${operation.toString(16)}`;
        const reason = FRIENDLY_ERRORS[code] ?? MtpResponseCode[code] ?? `0x${code.toString(16)}`;
        super(`${opName} failed: ${reason}`);
        this.name = 'MtpError';
    }
}

interface TransactionOptions {
    dataOut?: Bytes;
    /** Expected size of the incoming data phase, to size the first USB read. */
    dataInHint?: number;
    transactionId?: number;
}

interface TransactionResult {
    params: number[];
    data: Bytes | null;
}

// Transfer files in 16 MB chunks. Each chunk is a separate MTP transaction, and on a
// Samsung over USB 2 going from 4 MB to 16 MB lifted downloads from ~31 to ~36 MB/s while
// pause and cancel still answer within half a second. Must stay a multiple of the USB
// packet size, and below Chrome's 32 MB cap on a single USB transfer.
const CHUNK_SIZE = 16 * 1024 * 1024;

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Read size and quiet period used to clear stale data off the IN pipe when a session opens. */
const DRAIN_READ_SIZE = 4 * 1024 * 1024;
const DRAIN_IDLE_MS = 250;

function concatBytes(a: Bytes, b: Bytes): Bytes {
    const out = new Uint8Array(a.byteLength + b.byteLength);
    out.set(a, 0);
    out.set(b, a.byteLength);
    return out;
}

export class MtpDevice {
    private transactionId = 1;
    private transactionLock: Promise<void> = Promise.resolve();
    /** Bytes read from the bulk IN pipe that belong to the next container. */
    private pending: Bytes | null = null;
    /** A read that was abandoned after a timeout; it still owns the next bytes on the pipe. */
    private orphanRead: Promise<Bytes> | null = null;
    private operations: Set<number> = new Set();

    constructor() {
        usbManager.on('disconnected', () => {
            this.pending = null;
            this.orphanRead = null;
            this.operations = new Set();
            this.transactionId = 1;
        });
    }

    supports(operation: number): boolean {
        return this.operations.has(operation);
    }

    // ---------------------------------------------------------------- transport

    private runExclusive<T>(action: () => Promise<T>): Promise<T> {
        const previous = this.transactionLock;
        let release!: () => void;
        this.transactionLock = new Promise<void>(resolve => { release = resolve; });
        return previous.then(action).finally(release);
    }

    private nextTransactionId(): number {
        const id = this.transactionId;
        // 0 is reserved for OpenSession and 0xFFFFFFFF is invalid.
        this.transactionId = id >= 0xFFFFFFFE ? 1 : id + 1;
        return id;
    }

    /** Reads from the bulk IN pipe, skipping the zero-length packets that terminate transfers. */
    private async readNonEmpty(length: number): Promise<Bytes> {
        for (let attempt = 0; attempt < 4; attempt++) {
            let chunk: Bytes;
            if (this.orphanRead) {
                const orphan = this.orphanRead;
                this.orphanRead = null;
                chunk = await orphan;
            } else {
                chunk = await usbManager.transferIn(usbManager.alignIn(length));
            }
            if (chunk.byteLength > 0) return chunk;
        }
        throw new Error('The device sent no data');
    }

    private async readContainer(sizeHint = 0): Promise<MtpContainer> {
        let buf: Bytes;
        if (this.pending) {
            buf = this.pending;
            this.pending = null;
        } else {
            buf = await this.readNonEmpty(Math.max(sizeHint, 512));
        }
        // Some devices send the header as its own packet.
        while (buf.byteLength < MTP_HEADER_SIZE) {
            buf = concatBytes(buf, await this.readNonEmpty(512));
        }

        const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
        const length = view.getUint32(0, true);
        const type = view.getUint16(4, true) as MtpContainerType;
        const code = view.getUint16(6, true);
        const transactionId = view.getUint32(8, true);

        if (length < MTP_HEADER_SIZE || length === MTP_U32_MAX) {
            throw new Error('Malformed MTP container received from the device');
        }

        if (buf.byteLength >= length) {
            if (buf.byteLength > length) this.pending = buf.subarray(length);
            return { length, type, code, transactionId, payload: buf.subarray(MTP_HEADER_SIZE, length) };
        }

        const payload = new Uint8Array(length - MTP_HEADER_SIZE);
        payload.set(buf.subarray(MTP_HEADER_SIZE));
        let filled = buf.byteLength - MTP_HEADER_SIZE;
        while (filled < payload.byteLength) {
            const chunk = await usbManager.transferIn(usbManager.alignIn(payload.byteLength - filled));
            if (chunk.byteLength === 0) throw new Error('The device ended the transfer early');
            const take = Math.min(chunk.byteLength, payload.byteLength - filled);
            payload.set(chunk.subarray(0, take), filled);
            filled += take;
            if (take < chunk.byteLength) this.pending = chunk.subarray(take);
        }
        return { length, type, code, transactionId, payload };
    }

    /** Reads the response container of `transactionId`, discarding stale responses of cancelled transactions. */
    private async readResponse(operation: number, transactionId: number, first?: MtpContainer): Promise<number[]> {
        let container = first ?? await this.readContainer();
        for (let skipped = 0; skipped < 2; skipped++) {
            const isStale = container.type === MtpContainerType.Response
                && transactionId !== 0
                && container.transactionId !== 0
                && container.transactionId < transactionId;
            if (!isStale) break;
            container = await this.readContainer();
        }
        if (container.type !== MtpContainerType.Response) {
            throw new Error(`Unexpected MTP container type ${container.type}`);
        }
        if (container.code !== MtpResponseCode.OK) {
            throw new MtpError(container.code, operation);
        }
        const view = new DataView(container.payload.buffer, container.payload.byteOffset, container.payload.byteLength);
        const params: number[] = [];
        for (let offset = 0; offset + 4 <= view.byteLength; offset += 4) {
            params.push(view.getUint32(offset, true));
        }
        return params;
    }

    /** Sends a zero-length packet when a transfer ended exactly on a packet boundary. */
    private async terminateOut(bytesSent: number): Promise<void> {
        if (bytesSent % usbManager.packetSizeOut === 0) {
            await usbManager.transferOut(new Uint8Array(0));
        }
    }

    /** Runs one complete transaction. The caller must hold the transaction lock. */
    private async transact(operation: number, params: number[], options: TransactionOptions = {}): Promise<TransactionResult> {
        const tid = options.transactionId ?? this.nextTransactionId();
        await usbManager.transferOut(buildCommand(operation, tid, params));

        if (options.dataOut) {
            const container = buildDataContainer(operation, tid, options.dataOut);
            await usbManager.transferOut(container);
            await this.terminateOut(container.byteLength);
        }

        const hint = options.dataInHint ? options.dataInHint + MTP_HEADER_SIZE : 0;
        const first = await this.readContainer(hint);
        if (first.type === MtpContainerType.Data) {
            const responseParams = await this.readResponse(operation, tid);
            return { params: responseParams, data: first.payload };
        }
        return { params: await this.readResponse(operation, tid, first), data: null };
    }

    private run(operation: number, params: number[] = [], options?: TransactionOptions): Promise<TransactionResult> {
        return this.runExclusive(() => this.transact(operation, params, options));
    }

    private async runForData(operation: number, params: number[] = [], dataInHint?: number): Promise<Bytes> {
        const { data } = await this.run(operation, params, { dataInHint });
        if (!data) throw new Error(`${MtpOperationCode[operation]} returned no data`);
        return data;
    }

    /**
     * Abandons a transaction whose data phase was interrupted, so the next command starts
     * from a clean state. Best effort: the device's cooperation varies between vendors.
     */
    private async cancelTransaction(transactionId: number): Promise<number | null> {
        let responseCode: number | null = null;
        try {
            await usbManager.sendCancelRequest(transactionId);
            for (let attempt = 0; attempt < 50; attempt++) {
                if (await usbManager.getDeviceStatus() === MtpResponseCode.OK) break;
                await sleep(100);
            }
            // Most devices answer an interrupted transaction with a response container.
            // Drain it, but do not wait forever for devices that send nothing.
            const read = usbManager.transferIn(usbManager.alignIn(512));
            read.catch(() => { });
            const drained = await Promise.race([read, sleep(1500).then(() => null)]);
            if (!drained) {
                this.orphanRead = read;
            } else if (drained.byteLength >= MTP_HEADER_SIZE) {
                const view = new DataView(drained.buffer, drained.byteOffset, drained.byteLength);
                if (view.getUint16(4, true) === MtpContainerType.Response) responseCode = view.getUint16(6, true);
            }
        } catch (err) {
            console.warn('Failed to cancel MTP transaction cleanly:', err);
        }
        this.pending = null;
        return responseCode;
    }

    // ------------------------------------------------------------------ session

    /**
     * Discards data still queued on the IN pipe, e.g. the rest of a file whose transfer
     * was interrupted by a page reload. Without this the next command reads that stale
     * data as its reply and the connection hangs.
     */
    private async drainInPipe(): Promise<void> {
        let discarded = 0;
        for (let i = 0; i < 400; i++) {
            const read = this.orphanRead ?? usbManager.transferIn(usbManager.alignIn(DRAIN_READ_SIZE));
            this.orphanRead = null;
            read.catch(() => { });
            const chunk = await Promise.race([read, sleep(DRAIN_IDLE_MS).then(() => null)]);
            if (!chunk) {
                // The pipe is quiet. This read stays queued and will hold the next real reply.
                this.orphanRead = read;
                break;
            }
            discarded += chunk.byteLength;
        }
        if (discarded > 0) console.info(`Discarded ${discarded} stale bytes left over from an earlier transfer`);
    }

    async openSession(): Promise<void> {
        this.pending = null;
        this.orphanRead = null;
        await this.drainInPipe();

        // GetDeviceInfo is valid outside a session; it tells us which operations exist.
        try {
            const info = await this.getDeviceInfo();
            this.operations = info.operations;
        } catch (err) {
            console.warn('GetDeviceInfo failed; assuming the basic operation set', err);
            this.operations = new Set();
        }

        const sessionId = 1;
        try {
            // OpenSession must use transaction ID 0.
            await this.run(MtpOperationCode.OpenSession, [sessionId], { transactionId: 0 });
        } catch (err) {
            if (!(err instanceof MtpError) || err.code !== MtpResponseCode.SessionAlreadyOpen) throw err;
            // A previous page left its session open: close it and start fresh.
            await this.run(MtpOperationCode.CloseSession).catch(() => { });
            await this.run(MtpOperationCode.OpenSession, [sessionId], { transactionId: 0 });
        }
        this.transactionId = 1;
    }

    async closeSession(): Promise<void> {
        await this.run(MtpOperationCode.CloseSession).catch(() => { });
    }

    async getDeviceInfo(): Promise<MtpDeviceInfo> {
        const reader = new MtpReader(await this.runForData(MtpOperationCode.GetDeviceInfo));
        reader.u16(); // standard version
        reader.u32(); // vendor extension id
        reader.u16(); // vendor extension version
        reader.string(); // vendor extension description
        reader.u16(); // functional mode
        const operations = new Set(reader.u16Array());
        reader.u16Array(); // events
        reader.u16Array(); // device properties
        reader.u16Array(); // capture formats
        reader.u16Array(); // playback formats
        const manufacturer = reader.string();
        const model = reader.string();
        return { manufacturer, model, operations };
    }

    // ------------------------------------------------------------------ storage

    async getStorageIds(): Promise<number[]> {
        return new MtpReader(await this.runForData(MtpOperationCode.GetStorageIDs)).u32Array();
    }

    async getStorageInfo(storageId: number): Promise<MtpStorageInfo> {
        const reader = new MtpReader(await this.runForData(MtpOperationCode.GetStorageInfo, [storageId]));
        reader.u16(); // storage type
        reader.u16(); // filesystem type
        reader.u16(); // access capability
        const capacity = reader.u64();
        const freeSpace = reader.u64();
        reader.u32(); // free space in objects
        const description = reader.string();
        return { id: storageId, description, capacity, freeSpace };
    }

    // ------------------------------------------------------------------ objects

    async getObjectHandles(storageId: number, parentHandle: number = MTP_ROOT_HANDLE, format = 0): Promise<number[]> {
        const data = await this.runForData(MtpOperationCode.GetObjectHandles, [storageId, format, parentHandle]);
        return new MtpReader(data).u32Array();
    }

    async getObjectInfo(handle: number): Promise<MtpObjectInfo> {
        const reader = new MtpReader(await this.runForData(MtpOperationCode.GetObjectInfo, [handle]));
        const info: MtpObjectInfo = {
            storageId: reader.u32(),
            format: reader.u16(),
            protectionStatus: reader.u16(),
            compressedSize: reader.u32(),
            thumbFormat: reader.u16(),
            thumbCompressedSize: reader.u32(),
            thumbPixWidth: reader.u32(),
            thumbPixHeight: reader.u32(),
            imagePixWidth: reader.u32(),
            imagePixHeight: reader.u32(),
            imageBitDepth: reader.u32(),
            parentHandle: reader.u32(),
            associationType: reader.u16(),
            associationDesc: reader.u32(),
            sequenceNumber: reader.u32(),
            filename: reader.string(),
            dateCreated: reader.string(),
            dateModified: reader.string(),
            keywords: reader.string(),
            handle,
        };

        // The 32-bit size field saturates for files of 4 GB and more; ask for the real size.
        if (info.compressedSize === MTP_U32_MAX && info.format !== MtpObjectFormat.Association) {
            try {
                info.compressedSize = await this.getObjectSize(handle);
            } catch (err) {
                console.warn(`Could not read the 64-bit size of ${info.filename}`, err);
            }
        }
        return info;
    }

    private async getObjectSize(handle: number): Promise<number> {
        const data = await this.runForData(MtpOperationCode.GetObjectPropValue, [handle, MtpObjectProperty.ObjectSize]);
        return new MtpReader(data).u64();
    }

    /**
     * Reads one property of every direct child of a folder in a single transaction
     * (GetObjectPropList, depth 1). Returns values by object handle.
     */
    private async getChildProperty(parentHandle: number, property: MtpObjectProperty): Promise<Map<number, number | string>> {
        // Handle 0 with depth 1 means "the root folder"; 0xFFFFFFFF would mean the whole device.
        const handle = parentHandle === MTP_ROOT_HANDLE ? 0 : parentHandle;
        const reader = new MtpReader(await this.runForData(MtpOperationCode.GetObjectPropList, [handle, 0, property, 0, 1]));
        const values = new Map<number, number | string>();
        const count = reader.u32();
        for (let i = 0; i < count; i++) {
            const objectHandle = reader.u32();
            const code = reader.u16();
            const value = reader.value(reader.u16());
            if (code === property && value !== null) values.set(objectHandle, value);
        }
        return values;
    }

    /**
     * Fetches the basic details of all `handles` (children of `parentHandle`) with a few
     * GetObjectPropList requests instead of one GetObjectInfo per object. Objects the
     * device left out are missing from the result, so the caller can fetch them one by one.
     */
    private async describeChildren(storageId: number, parentHandle: number, handles: number[]): Promise<Map<number, MtpObjectInfo>> {
        const [storages, formats, sizes, names, dates] = [
            await this.getChildProperty(parentHandle, MtpObjectProperty.StorageID),
            await this.getChildProperty(parentHandle, MtpObjectProperty.ObjectFormat),
            await this.getChildProperty(parentHandle, MtpObjectProperty.ObjectSize),
            await this.getChildProperty(parentHandle, MtpObjectProperty.ObjectFileName),
            await this.getChildProperty(parentHandle, MtpObjectProperty.DateModified),
        ];

        const described = new Map<number, MtpObjectInfo>();
        for (const handle of handles) {
            const format = formats.get(handle);
            const filename = names.get(handle);
            // The root of every storage answers together, so keep only this storage's items.
            const objectStorage = storages.get(handle) ?? storageId;
            if (typeof format !== 'number' || typeof filename !== 'string' || objectStorage !== storageId) continue;

            const isFolder = format === MtpObjectFormat.Association;
            const kind = getFileKind({ format, filename });
            const hasPicture = kind === 'image' || kind === 'video';
            const date = dates.get(handle);
            const size = sizes.get(handle);
            described.set(handle, {
                storageId,
                format,
                protectionStatus: 0,
                compressedSize: typeof size === 'number' ? size : 0,
                thumbFormat: 0,
                // Unknown without GetObjectInfo: let photos and videos try for a thumbnail,
                // which fails quietly when there is none.
                thumbCompressedSize: hasPicture ? 1 : 0,
                thumbPixWidth: 0,
                thumbPixHeight: 0,
                imagePixWidth: 0,
                imagePixHeight: 0,
                imageBitDepth: 0,
                parentHandle: parentHandle === MTP_ROOT_HANDLE ? 0 : parentHandle,
                associationType: isFolder ? MtpAssociationType.GenericFolder : MtpAssociationType.Undefined,
                associationDesc: 0,
                sequenceNumber: 0,
                filename,
                dateCreated: '', // not requested; the details view hides an empty date
                dateModified: typeof date === 'string' ? date : '',
                keywords: '',
                handle,
            });
        }
        return described;
    }

    /** Lists the children of a folder. Items that vanish while listing are skipped. */
    async listObjects(
        storageId: number,
        parentHandle: number,
        options: { onProgress?: (done: number, total: number) => void; isStale?: () => boolean } = {},
    ): Promise<MtpObjectInfo[]> {
        const handles = await this.getObjectHandles(storageId, parentHandle);

        // Fast path: a handful of requests for the whole folder.
        let described = new Map<number, MtpObjectInfo>();
        if (handles.length > 1 && this.supports(MtpOperationCode.GetObjectPropList)) {
            try {
                described = await this.describeChildren(storageId, parentHandle, handles);
            } catch (err) {
                // A device refusal means no fast path here; transport errors are real failures.
                if (!(err instanceof MtpError)) throw err;
                console.warn('GetObjectPropList unavailable, listing one object at a time:', err.message);
            }
        }

        // Anything the fast path did not cover is read one object at a time.
        const objects: MtpObjectInfo[] = [];
        let done = described.size;
        for (const handle of handles) {
            if (options.isStale?.()) break;
            const known = described.get(handle);
            if (known) {
                objects.push(known);
                continue;
            }
            try {
                objects.push(await this.getObjectInfo(handle));
            } catch (err) {
                if (!(err instanceof MtpError)) throw err;
                console.warn(`Skipping object ${handle}:`, err.message);
            }
            done++;
            if (done % 25 === 0 || done === handles.length) options.onProgress?.(done, handles.length);
        }
        return objects;
    }

    async getThumbnail(handle: number): Promise<Bytes | null> {
        try {
            const { data } = await this.run(MtpOperationCode.GetThumb, [handle]);
            return data && data.byteLength > 0 ? data : null;
        } catch (err) {
            // Many files simply have no thumbnail; only transport failures are noteworthy.
            if (!(err instanceof MtpError)) console.warn('Thumbnail request failed', err);
            return null;
        }
    }

    // ----------------------------------------------------------------- download

    /**
     * Streams an object to `sink` chunk by chunk. Each chunk is its own transaction, so
     * other operations can interleave and pause/cancel take effect between chunks.
     */
    async downloadObject(
        handle: number,
        size: number,
        sink: (chunk: Bytes) => Promise<void>,
        onProgress?: (loaded: number, total: number) => void,
        control?: TransferControl,
    ): Promise<void> {
        const has64 = this.supports(MtpOperationCode.GetPartialObject64);
        if (size > MTP_U32_MAX && !has64) {
            throw new Error('This device cannot transfer files larger than 4 GB over MTP');
        }

        let offset = 0;
        let lastWrite: Promise<void> = Promise.resolve();

        while (offset < size) {
            await control?.waitIfPaused();
            throwIfAborted(control);

            const want = Math.min(CHUNK_SIZE, size - offset);
            const needs64 = offset + want > MTP_U32_MAX;
            const data = needs64
                ? await this.runForData(
                    MtpOperationCode.GetPartialObject64,
                    [handle, offset % 2 ** 32, Math.floor(offset / 2 ** 32), want],
                    want,
                )
                : await this.runForData(MtpOperationCode.GetPartialObject, [handle, offset, want], want);

            if (data.byteLength === 0) throw new Error('The device returned no data for this file');

            // Write the previous chunk while this one was being read, without letting
            // unwritten chunks pile up when the disk is slower than USB.
            await lastWrite;
            lastWrite = sink(data);
            lastWrite.catch(() => { });

            offset += data.byteLength;
            onProgress?.(Math.min(offset, size), size);
        }

        await lastWrite;
    }

    // ------------------------------------------------------------------- upload

    private buildObjectInfo(filename: string, size: number, format: number, parentHandle: number, storageId: number, modified: Date): Bytes {
        const filenameBytes = encodeMtpString(filename);
        const dateBytes = encodeMtpString(toMtpDateTime(modified));
        const isFolder = format === MtpObjectFormat.Association;

        // 52 bytes of fixed fields, then filename, date created, date modified and empty keywords.
        const fixedSize = 52;
        const buffer = new Uint8Array(fixedSize + filenameBytes.length + dateBytes.length * 2 + 1);
        const view = new DataView(buffer.buffer);
        let offset = 0;

        view.setUint32(offset, storageId, true); offset += 4;
        view.setUint16(offset, format, true); offset += 2;
        view.setUint16(offset, 0, true); offset += 2; // protection status
        view.setUint32(offset, Math.min(size, MTP_U32_MAX), true); offset += 4;
        offset += 2 + 4 + 4 + 4; // thumbnail format, size, width, height
        offset += 4 + 4 + 4; // image width, height, bit depth
        view.setUint32(offset, parentHandle === MTP_ROOT_HANDLE ? 0 : parentHandle, true); offset += 4;
        view.setUint16(offset, isFolder ? MtpAssociationType.GenericFolder : MtpAssociationType.Undefined, true); offset += 2;
        offset += 4 + 4; // association description, sequence number

        buffer.set(filenameBytes, offset); offset += filenameBytes.length;
        buffer.set(dateBytes, offset); offset += dateBytes.length;
        buffer.set(dateBytes, offset); offset += dateBytes.length;
        buffer[offset] = 0; // empty keywords

        return buffer;
    }

    /** Sends SendObjectInfo and returns the handle the device reserved. Caller holds the lock. */
    private async sendObjectInfo(filename: string, size: number, format: number, parentHandle: number, storageId: number, modified: Date): Promise<number> {
        const { params } = await this.transact(
            MtpOperationCode.SendObjectInfo,
            [storageId, parentHandle],
            { dataOut: this.buildObjectInfo(filename, size, format, parentHandle, storageId, modified) },
        );
        // Response parameters: storage ID, parent handle, new object handle.
        return params[2] ?? 0;
    }

    /** Uploads a file into `parentHandle` and returns the new object's handle. */
    async uploadFile(
        file: Blob,
        filename: string,
        parentHandle: number,
        storageId: number,
        onProgress?: (sent: number, total: number) => void,
        control?: TransferControl,
        modified: Date = new Date(),
    ): Promise<number> {
        // SendObject must directly follow SendObjectInfo, so both run under one lock.
        return this.runExclusive(async () => {
            await control?.waitIfPaused();
            throwIfAborted(control);

            const total = file.size;
            // Sizes that do not fit the 32-bit fields are announced as "unknown"; the
            // device then reads until the short packet that ends the transfer.
            const oversized = total > MTP_U32_MAX - MTP_HEADER_SIZE;

            const handle = await this.sendObjectInfo(
                filename, oversized ? MTP_U32_MAX : total, MtpObjectFormat.Undefined, parentHandle, storageId, modified,
            );

            const tid = this.nextTransactionId();
            await usbManager.transferOut(buildCommand(MtpOperationCode.SendObject, tid));

            try {
                // The first transfer carries the header, so it holds 12 bytes less file data;
                // that keeps every transfer but the last a multiple of the packet size.
                const readChunk = (offset: number) => {
                    const length = offset === 0 ? CHUNK_SIZE - MTP_HEADER_SIZE : CHUNK_SIZE;
                    const promise = file.slice(offset, Math.min(total, offset + length)).arrayBuffer();
                    promise.catch(() => { });
                    return promise;
                };

                let offset = 0;
                let bytesOnWire = 0;
                let nextRead: Promise<ArrayBuffer> | null = readChunk(0);

                while (nextRead) {
                    // Cancelling works here, between chunks; a pause holds the device.
                    await control?.waitIfPaused();
                    throwIfAborted(control);

                    const data: Bytes = new Uint8Array(await nextRead);
                    const nextOffset: number = offset + data.byteLength;
                    // Read the following chunk from disk while this one goes out over USB.
                    nextRead = nextOffset < total ? readChunk(nextOffset) : null;

                    let packet: Bytes = data;
                    if (offset === 0) {
                        packet = new Uint8Array(MTP_HEADER_SIZE + data.byteLength);
                        const containerLength = oversized ? MTP_U32_MAX : MTP_HEADER_SIZE + total;
                        writeContainerHeader(packet, containerLength, MtpContainerType.Data, MtpOperationCode.SendObject, tid);
                        packet.set(data, MTP_HEADER_SIZE);
                    } else if (data.byteLength === 0) {
                        throw new Error('The file could not be read completely');
                    }

                    await usbManager.transferOut(packet);
                    bytesOnWire += packet.byteLength;
                    offset = nextOffset;
                    onProgress?.(offset, total);
                }

                await this.terminateOut(bytesOnWire);
            } catch (err) {
                // The device is still waiting for the rest of the data phase.
                const code = await this.cancelTransaction(tid);
                if (control?.signal.aborted) throw abortError();
                // Prefer the device's own explanation (e.g. storage full) over the USB error.
                const deviceRefused = code !== null
                    && code !== MtpResponseCode.OK
                    && code !== MtpResponseCode.TransactionCancelled;
                throw deviceRefused ? new MtpError(code, MtpOperationCode.SendObject) : err;
            }

            await this.readResponse(MtpOperationCode.SendObject, tid);
            return handle;
        });
    }

    /** Creates a folder and returns its handle. Folders have no data, so no SendObject follows. */
    async createFolder(name: string, parentHandle: number, storageId: number): Promise<number> {
        return this.runExclusive(() =>
            this.sendObjectInfo(name, 0, MtpObjectFormat.Association, parentHandle, storageId, new Date()),
        );
    }

    // ---------------------------------------------------------------- mutations

    /** Deletes an object; folders are deleted together with their contents. */
    async deleteObject(handle: number): Promise<void> {
        await this.run(MtpOperationCode.DeleteObject, [handle, 0]);
    }

    async renameObject(handle: number, newName: string): Promise<void> {
        await this.run(
            MtpOperationCode.SetObjectPropValue,
            [handle, MtpObjectProperty.ObjectFileName],
            { dataOut: encodeMtpString(newName) },
        );
    }

    async moveObject(handle: number, storageId: number, newParentHandle: number): Promise<void> {
        // For MoveObject and CopyObject the root is addressed as parent 0.
        const parent = newParentHandle === MTP_ROOT_HANDLE ? 0 : newParentHandle;
        await this.run(MtpOperationCode.MoveObject, [handle, storageId, parent]);
    }

    async copyObject(handle: number, storageId: number, newParentHandle: number): Promise<number> {
        const parent = newParentHandle === MTP_ROOT_HANDLE ? 0 : newParentHandle;
        const { params } = await this.run(MtpOperationCode.CopyObject, [handle, storageId, parent]);
        return params[0] ?? 0;
    }
}

export const mtpDevice = new MtpDevice();


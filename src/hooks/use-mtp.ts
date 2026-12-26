import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { mtpDevice, MtpObjectInfo } from '@/lib/mtp/mtp-device';
import { FolderNames, nameKey } from '@/lib/mtp/folder-names';
import { DeviceBusyError, NoMtpInterfaceError, UsbManager, usbManager, type Bytes } from '@/lib/usb/usb-manager';
import { MTP_ROOT_HANDLE, MtpObjectFormat } from '@/lib/mtp/constants';
import { TransferControl, TransferController, errorMessage, isAbortError } from '@/lib/mtp/transfer-control';
import { UploadEntry, entriesFromFileList } from '@/utils/drop';
import { getFileKind, isPreviewable, mimeTypeOf, type FileKind, type TypeFilter } from '@/utils/file-kind';

export interface FileTransfer {
    id: string;
    filename: string;
    loaded: number;
    total: number;
    status: 'pending' | 'downloading' | 'uploading' | 'completed' | 'error' | 'paused' | 'cancelled';
    error?: string;
    timestamp: number;
    speed?: number; // bytes per second
    direction: 'download' | 'upload';
    /** Downloads: the Mac folder it was saved in, when known. */
    savedIn?: string;
    /** Downloads: the saved file can be opened in a browser tab. */
    canOpen?: boolean;
    /** Uploads: the phone folder the file landed in. */
    phoneFolder?: { storageId: number; path: PathEntry[] };
}

/** Pickers share this id, so each one opens in the folder the user saved to last time. */
const SAVE_PICKER_ID = 'webmtp-save';

/**
 * Where the connection stands, so the connect screen can say what to do next.
 * - idle: no phone in use yet.
 * - opening: the browser is opening the phone and reading its storage.
 * - needs-file-transfer: the phone is plugged in but shares no files yet, because it is
 *   locked or still in "Charging" mode. The app waits and opens the files on its own.
 * - ready: files are showing.
 */
export type ConnectionPhase = 'idle' | 'opening' | 'needs-file-transfer' | 'ready';

/** How often to ask a locked phone whether its storage is available yet. */
const STORAGE_POLL_MS = 1200;

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** WebMTP tabs use this channel to find out which of them holds the phone, and to hand it over. */
const TAB_CHANNEL = 'webmtp-usb';
type TabMessage = 'who-has-phone' | 'i-have-phone' | 'release-phone';

export interface PathEntry {
    handle: number;
    name: string;
}

export interface StorageSummary {
    id: number;
    name: string;
    capacity: number;
    freeSpace: number;
}

type ProgressFn = (loaded: number, total: number) => void;
type TransferWork = (onProgress: ProgressFn, control: TransferControl) => Promise<void>;

interface NavState {
    stacks: PathEntry[][];
    index: number;
}

const INITIAL_NAV: NavState = { stacks: [[]], index: 0 };

const isFolder = (file: MtpObjectInfo) => file.format === MtpObjectFormat.Association;
const isVideo = (file: MtpObjectInfo) =>
    file.format === MtpObjectFormat.MPEG || file.format === MtpObjectFormat.AVI
    || file.format === MtpObjectFormat.WMV || file.format === MtpObjectFormat.MP4;

const subscribeNever = () => () => { };

/** Returns `name`, or "name (1).ext" etc. if that name is already taken in `dir`. */
async function uniqueFileName(dir: FileSystemDirectoryHandle, name: string): Promise<string> {
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    for (let n = 0; ; n++) {
        const candidate = n === 0 ? name : `${base} (${n})${ext}`;
        try {
            await dir.getFileHandle(candidate);
        } catch (err) {
            if ((err as { name?: string }).name === 'NotFoundError') return candidate;
            throw err;
        }
    }
}

/** Streams a device file into a local file handle, leaving nothing half-written behind on failure. */
async function saveToHandle(
    file: MtpObjectInfo,
    handle: FileSystemFileHandle,
    onProgress: ProgressFn,
    control: TransferControl,
    removeOnFailure: () => Promise<void>,
): Promise<void> {
    const writable = await handle.createWritable();
    try {
        await mtpDevice.downloadObject(file.handle, file.compressedSize, chunk => writable.write(chunk), onProgress, control);
        await writable.close();
    } catch (err) {
        await writable.abort().catch(() => { });
        await removeOnFailure().catch(() => { });
        throw err;
    }
}

/** Fallback for browsers without the File System Access API: buffer in memory, then save. */
async function saveViaBlob(file: MtpObjectInfo, onProgress: ProgressFn, control: TransferControl): Promise<void> {
    const parts: Bytes[] = [];
    await mtpDevice.downloadObject(
        file.handle,
        file.compressedSize,
        async chunk => { parts.push(chunk); },
        onProgress,
        control,
    );
    const url = URL.createObjectURL(new Blob(parts, { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = file.filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    // The browser needs the URL until it has started saving the blob.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function useMtp() {
    const isSupported = useSyncExternalStore(subscribeNever, () => UsbManager.isSupported, () => true);

    const [phase, setPhase] = useState<ConnectionPhase>('idle');
    // The phone dropped off USB while we waited for File transfer: it usually comes straight
    // back in the new mode, but Chrome may need the user to pick it again.
    const [phoneRestarted, setPhoneRestarted] = useState(false);
    // Another WebMTP tab has the phone open; only one tab can use it at a time.
    const [heldByOtherTab, setHeldByOtherTab] = useState(false);
    const [deviceName, setDeviceName] = useState('');
    const [storages, setStorages] = useState<StorageSummary[]>([]);
    const [currentStorageId, setCurrentStorageId] = useState<number | null>(null);
    const [nav, setNav] = useState<NavState>(INITIAL_NAV);
    const [files, setFiles] = useState<MtpObjectInfo[]>([]);
    const [isLoadingFiles, setIsLoadingFiles] = useState(false);
    const [loadProgress, setLoadProgress] = useState<{ done: number; total: number } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [sortBy, setSortBy] = useState<'name' | 'date' | 'size'>('name');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
    const [viewMode, setViewMode] = useState<'list' | 'grid'>('grid');
    const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
    const [transfers, setTransfers] = useState<FileTransfer[]>([]);
    const [selectedFiles, setSelectedFiles] = useState<Set<number>>(new Set());
    const [lastSelectedIndex, setLastSelectedIndex] = useState<number | null>(null);
    const [thumbnails, setThumbnails] = useState<Record<number, string>>({});

    const pathStack = nav.stacks[nav.index];
    const currentParentHandle = pathStack.at(-1)?.handle ?? MTP_ROOT_HANDLE;

    // The folder currently shown, readable from async code without stale closures.
    const locationRef = useRef<{ storageId: number | null; parent: number }>({ storageId: null, parent: MTP_ROOT_HANDLE });
    const loadGenerationRef = useRef(0);
    const connectingRef = useRef(false);
    const phaseRef = useRef<ConnectionPhase>('idle');
    // Bumped to stop waiting for storage (cancel, unplug or a fresh attempt).
    const waitGenerationRef = useRef(0);
    const tabChannelRef = useRef<BroadcastChannel | null>(null);

    const thumbnailGenerationRef = useRef(0);
    const requestedThumbnailsRef = useRef<Set<number>>(new Set());
    const thumbnailQueueRef = useRef<MtpObjectInfo[]>([]);
    const thumbnailUrlsRef = useRef<string[]>([]);
    const isProcessingThumbnailsRef = useRef(false);
    const activeDownloadsRef = useRef(0);

    const controllersRef = useRef<Map<string, TransferController>>(new Map());
    /** Completed downloads that can be reopened, by transfer id. */
    const savedFilesRef = useRef<Map<string, FileSystemFileHandle>>(new Map());

    const clearError = useCallback(() => setError(null), []);

    const clearSelection = useCallback(() => {
        setSelectedFiles(new Set());
        setLastSelectedIndex(null);
    }, []);

    // ------------------------------------------------------------- thumbnails

    const resetThumbnails = useCallback(() => {
        thumbnailGenerationRef.current++;
        thumbnailQueueRef.current = [];
        requestedThumbnailsRef.current.clear();
        thumbnailUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
        thumbnailUrlsRef.current = [];
        setThumbnails({});
    }, []);

    const processThumbnailQueue = useCallback(async () => {
        if (isProcessingThumbnailsRef.current) return;
        isProcessingThumbnailsRef.current = true;
        try {
            // Downloads get the USB link to themselves; thumbnails resume when they finish.
            while (thumbnailQueueRef.current.length > 0 && activeDownloadsRef.current === 0) {
                // Newest request first: it is the one the user is looking at right now.
                const file = thumbnailQueueRef.current.pop()!;
                const generation = thumbnailGenerationRef.current;

                const data = await mtpDevice.getThumbnail(file.handle);
                if (!data || generation !== thumbnailGenerationRef.current) continue;

                const url = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }));
                thumbnailUrlsRef.current.push(url);
                setThumbnails(prev => ({ ...prev, [file.handle]: url }));
            }
        } finally {
            isProcessingThumbnailsRef.current = false;
        }
    }, []);

    const loadThumbnail = useCallback((file: MtpObjectInfo) => {
        if (requestedThumbnailsRef.current.has(file.handle)) return;
        // Devices often report size 0 for video thumbnails that they can still generate.
        if (file.thumbCompressedSize === 0 && !isVideo(file)) return;

        requestedThumbnailsRef.current.add(file.handle);
        thumbnailQueueRef.current.push(file);
        void processThumbnailQueue();
    }, [processThumbnailQueue]);

    // ---------------------------------------------------------------- listing

    const loadFiles = useCallback(async (storageId: number, parentHandle: number) => {
        const generation = ++loadGenerationRef.current;
        const isStale = () => generation !== loadGenerationRef.current;
        locationRef.current = { storageId, parent: parentHandle };

        setIsLoadingFiles(true);
        setLoadProgress(null);
        resetThumbnails();

        try {
            const list = await mtpDevice.listObjects(storageId, parentHandle, {
                isStale,
                onProgress: (done, total) => {
                    if (!isStale()) setLoadProgress({ done, total });
                },
            });
            if (isStale()) return;
            setFiles(list);
        } catch (err) {
            if (isStale()) return;
            console.error(err);
            setFiles([]);
            setError(`Failed to load files: ${errorMessage(err)}`);
        } finally {
            if (!isStale()) setIsLoadingFiles(false);
        }
    }, [resetThumbnails]);

    const refresh = useCallback(async () => {
        const { storageId, parent } = locationRef.current;
        if (storageId !== null) await loadFiles(storageId, parent);
    }, [loadFiles]);

    const refreshStorages = useCallback(async () => {
        const ids = await mtpDevice.getStorageIds();
        const summaries: StorageSummary[] = [];
        for (const [index, id] of ids.entries()) {
            try {
                const info = await mtpDevice.getStorageInfo(id);
                summaries.push({ id, name: info.description || `Storage ${index + 1}`, capacity: info.capacity, freeSpace: info.freeSpace });
            } catch {
                summaries.push({ id, name: `Storage ${index + 1}`, capacity: 0, freeSpace: 0 });
            }
        }
        setStorages(summaries);
        return summaries;
    }, []);

    // ------------------------------------------------------------- connection

    const resetBrowserState = useCallback(() => {
        loadGenerationRef.current++;
        locationRef.current = { storageId: null, parent: MTP_ROOT_HANDLE };
        setFiles([]);
        setNav(INITIAL_NAV);
        setStorages([]);
        setCurrentStorageId(null);
        setIsLoadingFiles(false);
        setLoadProgress(null);
        clearSelection();
        resetThumbnails();
    }, [clearSelection, resetThumbnails]);

    const changePhase = useCallback((next: ConnectionPhase) => {
        phaseRef.current = next;
        setPhase(next);
        if (next === 'opening' || next === 'ready') setPhoneRestarted(false);
    }, []);

    /**
     * Waits until the phone shares its storage, which happens once it is unlocked and in
     * File transfer mode. Resolves to the storages, or null if the wait was cancelled or the
     * phone went away.
     */
    const waitForStorage = useCallback(async (): Promise<StorageSummary[] | null> => {
        const generation = ++waitGenerationRef.current;
        while (generation === waitGenerationRef.current && usbManager.isConnected) {
            await sleep(STORAGE_POLL_MS);
            if (generation !== waitGenerationRef.current || !usbManager.isConnected) break;
            try {
                const found = await refreshStorages();
                if (found.length > 0) return found;
            } catch {
                // A phone mid-unlock can briefly refuse requests; keep asking.
            }
        }
        return null;
    }, [refreshStorages]);

    /** The phone is claimed elsewhere: ask other WebMTP tabs, then explain what to do. */
    const reportBusy = useCallback(() => {
        setError(new DeviceBusyError().message);
        tabChannelRef.current?.postMessage('who-has-phone' satisfies TabMessage);
    }, []);

    const connectDevice = useCallback(async (interactive: boolean) => {
        if (connectingRef.current) return;
        connectingRef.current = true;
        waitGenerationRef.current++;
        if (interactive) {
            setError(null);
            setHeldByOtherTab(false);
        }
        const previousPhase = phaseRef.current;

        try {
            if (!usbManager.isConnected) {
                if (interactive) {
                    await usbManager.requestDevice();
                } else {
                    const result = await usbManager.autoConnect();
                    if (result.status === 'not-file-transfer') {
                        setDeviceName(result.deviceName);
                        changePhase('needs-file-transfer');
                        return;
                    }
                    if (result.status === 'busy') reportBusy();
                    if (result.status !== 'connected') return;
                }
            }
            changePhase('opening');
            setDeviceName(usbManager.deviceName);

            await mtpDevice.openSession();
            let found = await refreshStorages();
            if (found.length === 0) {
                // Locked, or File transfer not chosen yet: wait for the phone instead of failing.
                changePhase('needs-file-transfer');
                connectingRef.current = false;
                const waited = await waitForStorage();
                if (!waited) return;
                found = waited;
            }
            setCurrentStorageId(found[0].id);
            await loadFiles(found[0].id, MTP_ROOT_HANDLE);
            changePhase('ready');
        } catch (err) {
            if (err instanceof NoMtpInterfaceError) {
                // Charging-only mode. Switching to File transfer re-attaches the phone, and the
                // USB connect listener picks it up from there.
                setDeviceName(err.deviceName);
                changePhase('needs-file-transfer');
                return;
            }
            // Closing the device chooser without picking anything is not an error.
            const dismissed = (err as { name?: string }).name === 'NotFoundError';
            if (err instanceof DeviceBusyError) {
                reportBusy();
            } else if (!dismissed) {
                console.error(err);
                setError(errorMessage(err));
            }
            changePhase(dismissed ? previousPhase : 'idle');
            await usbManager.disconnect();
        } finally {
            connectingRef.current = false;
        }
    }, [changePhase, loadFiles, refreshStorages, reportBusy, waitForStorage]);

    const connect = useCallback(() => connectDevice(true), [connectDevice]);

    /** Asks the WebMTP tab that holds the phone to let go, then connects here. */
    const takeOverPhone = useCallback(async () => {
        tabChannelRef.current?.postMessage('release-phone' satisfies TabMessage);
        setError(null);
        setHeldByOtherTab(false);
        await sleep(700);
        await connectDevice(false);
    }, [connectDevice]);

    /** Stops waiting for the phone and returns to the start. */
    const cancelConnect = useCallback(async () => {
        waitGenerationRef.current++;
        changePhase('idle');
        setPhoneRestarted(false);
        await mtpDevice.closeSession();
        await usbManager.disconnect();
    }, [changePhase]);

    const disconnect = useCallback(async () => {
        controllersRef.current.forEach(controller => controller.cancel());
        await mtpDevice.closeSession();
        await usbManager.disconnect();
        changePhase('idle');
    }, [changePhase]);

    const onUsbDisconnected = useEffectEvent(() => {
        controllersRef.current.forEach(controller => controller.cancel());
        waitGenerationRef.current++;
        resetBrowserState();
        if (phaseRef.current === 'needs-file-transfer') {
            // Choosing File transfer makes the phone drop off USB and come back. Keep guiding.
            setPhoneRestarted(true);
        } else {
            setDeviceName('');
            changePhase('idle');
        }
    });
    // Any phone leaving USB while we wait for File transfer is most likely ours switching modes.
    const onDeviceDetached = useEffectEvent(() => {
        if (phaseRef.current === 'needs-file-transfer') setPhoneRestarted(true);
    });
    const onDeviceAttached = useEffectEvent(() => {
        if (!usbManager.isConnected) void connectDevice(false);
    });
    const onTabMessage = useEffectEvent((message: TabMessage) => {
        if (message === 'who-has-phone') {
            if (usbManager.isConnected) tabChannelRef.current?.postMessage('i-have-phone' satisfies TabMessage);
        } else if (message === 'i-have-phone') {
            if (!usbManager.isConnected) {
                setHeldByOtherTab(true);
                setError(null);
            }
        } else if (message === 'release-phone' && usbManager.isConnected) {
            waitGenerationRef.current++;
            controllersRef.current.forEach(controller => controller.cancel());
            void mtpDevice.closeSession()
                .then(() => usbManager.disconnect())
                .then(() => setError('Your phone moved to another WebMTP tab.'));
        }
    });

    useEffect(() => {
        if (!UsbManager.isSupported) return;

        usbManager.on('disconnected', onUsbDisconnected);
        // Listen before the hook's own handler resets the phase, so a mode switch is noticed.
        const handleDetach = () => onDeviceDetached();
        const handleAttach = () => onDeviceAttached();
        navigator.usb.addEventListener('disconnect', handleDetach);
        navigator.usb.addEventListener('connect', handleAttach);
        const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(TAB_CHANNEL);
        if (channel) channel.onmessage = (event: MessageEvent<TabMessage>) => onTabMessage(event.data);
        tabChannelRef.current = channel;

        // Reconnect to a previously authorised device, or resume a connection kept by this tab.
        const autoConnectTimer = setTimeout(() => void connectDevice(false), 0);

        const thumbnailUrls = thumbnailUrlsRef;
        const waitGeneration = waitGenerationRef;
        return () => {
            clearTimeout(autoConnectTimer);
            waitGeneration.current++;
            usbManager.off('disconnected', onUsbDisconnected);
            navigator.usb.removeEventListener('disconnect', handleDetach);
            navigator.usb.removeEventListener('connect', handleAttach);
            channel?.close();
            tabChannelRef.current = null;
            thumbnailUrls.current.forEach(url => URL.revokeObjectURL(url));
            thumbnailUrls.current = [];
        };
    }, [connectDevice]);

    // ------------------------------------------------------------- navigation

    const openPath = useCallback((stack: PathEntry[]) => {
        clearSelection();
        setError(null);
        // A filter picked in one folder must not silently hide files in the next.
        setTypeFilter('all');
        const { storageId } = locationRef.current;
        if (storageId === null) return;
        void loadFiles(storageId, stack.at(-1)?.handle ?? MTP_ROOT_HANDLE);
    }, [clearSelection, loadFiles]);

    const pushPath = useCallback((stack: PathEntry[]) => {
        setNav(prev => {
            const stacks = [...prev.stacks.slice(0, prev.index + 1), stack];
            return { stacks, index: stacks.length - 1 };
        });
        openPath(stack);
    }, [openPath]);

    const navigate = useCallback((folder: MtpObjectInfo) => {
        if (!isFolder(folder) || currentParentHandle === folder.handle) return;
        pushPath([...pathStack, { handle: folder.handle, name: folder.filename }]);
    }, [currentParentHandle, pathStack, pushPath]);

    const navigateUp = useCallback(() => {
        if (pathStack.length > 0) pushPath(pathStack.slice(0, -1));
    }, [pathStack, pushPath]);

    /** Jumps to an ancestor in the breadcrumb trail; index 0 is the first folder below the root. */
    const navigateToPathIndex = useCallback((index: number) => {
        if (index < pathStack.length - 1) pushPath(pathStack.slice(0, index + 1));
    }, [pathStack, pushPath]);

    /** Shows a phone folder given its full breadcrumb trail, switching storage if needed. */
    const openPhoneFolder = useCallback((storageId: number, path: PathEntry[]) => {
        if (storageId !== locationRef.current.storageId) setCurrentStorageId(storageId);
        clearSelection();
        setError(null);
        setTypeFilter('all');
        setSearchQuery('');
        setNav(prev => {
            const stacks = [...prev.stacks.slice(0, prev.index + 1), path];
            return { stacks, index: stacks.length - 1 };
        });
        void loadFiles(storageId, path.at(-1)?.handle ?? MTP_ROOT_HANDLE);
    }, [clearSelection, loadFiles]);

    const goHome = useCallback(() => {
        if (pathStack.length > 0) pushPath([]);
    }, [pathStack, pushPath]);

    const goBack = useCallback(() => {
        if (nav.index <= 0) return;
        setNav({ ...nav, index: nav.index - 1 });
        openPath(nav.stacks[nav.index - 1]);
    }, [nav, openPath]);

    const goForward = useCallback(() => {
        if (nav.index >= nav.stacks.length - 1) return;
        setNav({ ...nav, index: nav.index + 1 });
        openPath(nav.stacks[nav.index + 1]);
    }, [nav, openPath]);

    const selectStorage = useCallback((storageId: number) => {
        if (storageId === locationRef.current.storageId) return;
        setCurrentStorageId(storageId);
        setNav(INITIAL_NAV);
        clearSelection();
        setTypeFilter('all');
        void loadFiles(storageId, MTP_ROOT_HANDLE);
    }, [clearSelection, loadFiles]);

    // -------------------------------------------------------------- transfers

    const patchTransfer = useCallback((id: string, patch: Partial<FileTransfer>) => {
        setTransfers(prev => prev.map(t => t.id === id ? { ...t, ...patch } : t));
    }, []);

    /** Keeps a finished download's file handle so the transfer list can open it again. */
    const rememberSavedFile = useCallback((id: string, handle: FileSystemFileHandle, folder: string | undefined) => {
        savedFilesRef.current.set(id, handle);
        patchTransfer(id, { savedIn: folder, canOpen: isPreviewable(handle.name) });
    }, [patchTransfer]);

    /** Opens a finished download in a new browser tab. */
    const openTransfer = useCallback(async (id: string) => {
        const handle = savedFilesRef.current.get(id);
        if (!handle) return;
        // Open the tab during the click, so popup blockers allow it, then point it at the file.
        const tab = window.open('', '_blank');
        try {
            const saved = await handle.getFile();
            const url = URL.createObjectURL(new Blob([saved], { type: saved.type || mimeTypeOf(handle.name) }));
            if (tab) tab.location.href = url;
            else window.location.assign(url);
            setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
        } catch (err) {
            tab?.close();
            setError(`Could not open ${handle.name}. It may have been moved or deleted. (${errorMessage(err)})`);
        }
    }, []);

    /** Registers transfers as pending, each with its own pause/cancel controller. */
    const addTransfers = useCallback((items: Array<Pick<FileTransfer, 'filename' | 'total' | 'direction'>>) => {
        const created = items.map((item): FileTransfer => ({
            ...item,
            id: crypto.randomUUID(),
            loaded: 0,
            status: 'pending',
            timestamp: Date.now(),
            speed: 0,
        }));
        created.forEach(t => controllersRef.current.set(t.id, new TransferController()));
        setTransfers(prev => [...created, ...prev]);
        return created;
    }, []);

    /** Runs one registered transfer and keeps its status, progress and speed up to date. */
    const runTransfer = useCallback(async (transfer: FileTransfer, work: TransferWork): Promise<boolean> => {
        const { id, direction } = transfer;
        const controller = controllersRef.current.get(id);
        if (!controller || controller.signal.aborted) {
            // Cancelled while it was still waiting in the queue.
            controllersRef.current.delete(id);
            patchTransfer(id, { status: 'cancelled' });
            return false;
        }

        if (direction === 'download') activeDownloadsRef.current++;
        patchTransfer(id, { status: direction === 'download' ? 'downloading' : 'uploading' });

        let lastLoaded = 0;
        let lastTime = performance.now();
        const onProgress: ProgressFn = (loaded, total) => {
            const now = performance.now();
            if (controller.resumedAt > lastTime) {
                // Do not count the time spent paused as transfer time.
                lastTime = controller.resumedAt;
                lastLoaded = loaded;
            }
            const elapsed = now - lastTime;
            if (elapsed >= 1000) {
                patchTransfer(id, { loaded, total, speed: ((loaded - lastLoaded) / elapsed) * 1000 });
                lastTime = now;
                lastLoaded = loaded;
            } else {
                patchTransfer(id, { loaded, total });
            }
        };

        try {
            await work(onProgress, controller);
            setTransfers(prev => prev.map(t => t.id === id ? { ...t, status: 'completed', loaded: t.total, speed: 0 } : t));
            return true;
        } catch (err) {
            if (isAbortError(err)) {
                patchTransfer(id, { status: 'cancelled', speed: 0 });
            } else {
                console.error(err);
                patchTransfer(id, { status: 'error', error: errorMessage(err), speed: 0 });
            }
            return false;
        } finally {
            controllersRef.current.delete(id);
            if (direction === 'download') {
                activeDownloadsRef.current--;
                void processThumbnailQueue();
            }
        }
    }, [patchTransfer, processThumbnailQueue]);

    const pauseTransfer = useCallback((id: string) => {
        const controller = controllersRef.current.get(id);
        if (!controller) return;
        controller.pause();
        patchTransfer(id, { status: 'paused', speed: 0 });
    }, [patchTransfer]);

    const resumeTransfer = useCallback((id: string) => {
        const controller = controllersRef.current.get(id);
        if (!controller) return;
        controller.resume();
        setTransfers(prev => prev.map(t =>
            t.id === id ? { ...t, status: t.direction === 'upload' ? 'uploading' : 'downloading' } : t,
        ));
    }, []);

    const cancelTransfer = useCallback((id: string) => {
        const controller = controllersRef.current.get(id);
        if (!controller) return;
        // The transfer loop notices the abort, cleans up and drops its controller.
        controller.cancel();
        patchTransfer(id, { status: 'cancelled', speed: 0 });
    }, [patchTransfer]);

    const downloadFile = useCallback(async (file: MtpObjectInfo) => {
        if (isFolder(file)) return;

        // Open the save dialog first, while the click's user activation is still valid.
        let target: FileSystemFileHandle | null = null;
        if (window.showSaveFilePicker) {
            try {
                target = await window.showSaveFilePicker({ suggestedName: file.filename, id: SAVE_PICKER_ID, startIn: 'downloads' });
            } catch (err) {
                if (isAbortError(err)) return; // the user closed the dialog
                target = null; // e.g. activation expired: fall back to an in-memory download
            }
        }

        const [transfer] = addTransfers([{ filename: file.filename, total: file.compressedSize, direction: 'download' }]);
        const saved = await runTransfer(transfer, async (onProgress, control) => {
            if (!target) return saveViaBlob(file, onProgress, control);
            // Only clean up files this download created; an existing file the user chose to
            // replace keeps its old contents when the download fails.
            const createdEmpty = (await target.getFile()).size === 0;
            await saveToHandle(file, target, onProgress, control, async () => {
                if (createdEmpty) await target.remove?.();
            });
        });
        if (saved && target) rememberSavedFile(transfer.id, target, undefined);
    }, [addTransfers, runTransfer, rememberSavedFile]);

    const downloadMultiple = useCallback(async (handles: number[]) => {
        const selected = handles
            .map(handle => files.find(f => f.handle === handle))
            .filter((file): file is MtpObjectInfo => file !== undefined);
        if (selected.length === 0) return;

        const storageId = locationRef.current.storageId;
        if (storageId === null) return;

        if (!window.showDirectoryPicker) {
            // Without a directory picker, save plain files one by one; folders cannot be recreated.
            const plainFiles = selected.filter(file => !isFolder(file));
            if (plainFiles.length < selected.length) {
                setError('This browser cannot download folders. Open the folder and download its files instead.');
            }
            const queued = addTransfers(plainFiles.map(file => ({ filename: file.filename, total: file.compressedSize, direction: 'download' as const })));
            for (const [i, file] of plainFiles.entries()) {
                await runTransfer(queued[i], (onProgress, control) => saveViaBlob(file, onProgress, control));
            }
            return;
        }

        let root: FileSystemDirectoryHandle;
        try {
            root = await window.showDirectoryPicker({ mode: 'readwrite', id: SAVE_PICKER_ID, startIn: 'downloads' });
        } catch (err) {
            if (isAbortError(err)) return; // the user closed the dialog
            setError('Cannot access the selected folder. Try creating a new folder inside it and selecting that one instead.');
            return;
        }

        // Recreate the folder structure locally and collect every file to download.
        const jobs: Array<{ file: MtpObjectInfo; dir: FileSystemDirectoryHandle; folder: string }> = [];
        const collect = async (items: MtpObjectInfo[], dir: FileSystemDirectoryHandle, folder: string) => {
            for (const item of items) {
                if (isFolder(item)) {
                    const subDir = await dir.getDirectoryHandle(item.filename, { create: true });
                    await collect(await mtpDevice.listObjects(storageId, item.handle), subDir, `${folder} › ${item.filename}`);
                } else {
                    jobs.push({ file: item, dir, folder });
                }
            }
        };
        try {
            await collect(selected, root, root.name);
        } catch (err) {
            console.error(err);
            setError(`Could not prepare the download: ${errorMessage(err)}`);
            return;
        }

        const queued = addTransfers(jobs.map(({ file }) => ({ filename: file.filename, total: file.compressedSize, direction: 'download' as const })));
        for (const [i, { file, dir, folder }] of jobs.entries()) {
            let target: FileSystemFileHandle | null = null;
            const saved = await runTransfer(queued[i], async (onProgress, control) => {
                // Never overwrite a file that already exists in the chosen folder.
                const name = await uniqueFileName(dir, file.filename);
                target = await dir.getFileHandle(name, { create: true });
                await saveToHandle(file, target, onProgress, control, () => dir.removeEntry(name));
            });
            if (saved && target) rememberSavedFile(queued[i].id, target, folder);
        }
    }, [files, addTransfers, runTransfer, rememberSavedFile]);

    const uploadFiles = useCallback(async (input: FileList | UploadEntry[]) => {
        const { storageId, parent } = locationRef.current;
        if (storageId === null) return;

        const entries = Array.isArray(input) ? input : entriesFromFileList(input);
        if (entries.length === 0) return;

        const queued = addTransfers(entries.map(({ file }) => ({ filename: file.name, total: file.size, direction: 'upload' as const })));

        // Resolve each folder path once, reusing folders that already exist on the device.
        const folderHandles = new Map<string, Promise<number>>([['', Promise.resolve(parent)]]);
        const createdFolders = new Set<number>();
        const names = new FolderNames(storageId);
        const ensureFolder = (path: string): Promise<number> => {
            const known = folderHandles.get(path);
            if (known) return known;

            const slash = path.lastIndexOf('/');
            const parentPath = slash === -1 ? '' : path.slice(0, slash);
            const name = path.slice(slash + 1);
            const resolved = (async () => {
                const parentHandle = await ensureFolder(parentPath);
                if (!createdFolders.has(parentHandle)) {
                    const siblings = await mtpDevice.listObjects(storageId, parentHandle);
                    const existing = siblings.find(item => isFolder(item) && nameKey(item.filename) === nameKey(name));
                    if (existing) return existing.handle;
                }
                const handle = await names.claim(parentHandle, name, () => mtpDevice.createFolder(name, parentHandle, storageId));
                createdFolders.add(handle);
                return handle;
            })();
            // Rejections are reported by every upload that awaits this folder.
            resolved.catch(() => { });
            folderHandles.set(path, resolved);
            return resolved;
        };

        const basePath = pathStack;
        for (const [i, { file, relativePath }] of entries.entries()) {
            const folderNames = relativePath.split('/').slice(0, -1);
            const sent = await runTransfer(queued[i], async (onProgress, control) => {
                const destination = await ensureFolder(folderNames.join('/'));
                const modified = file.lastModified ? new Date(file.lastModified) : new Date();
                await names.claim(destination, file.name, () =>
                    mtpDevice.uploadFile(file, file.name, destination, storageId, onProgress, control, modified));
            });
            if (sent) {
                // The breadcrumb trail to the folder the file landed in, for "Show on phone".
                const path = [...basePath];
                for (let depth = 1; depth <= folderNames.length; depth++) {
                    path.push({ handle: await ensureFolder(folderNames.slice(0, depth).join('/')), name: folderNames[depth - 1] });
                }
                patchTransfer(queued[i].id, { phoneFolder: { storageId, path } });
            }
        }

        // Show the new files, unless the user has moved on to another folder meanwhile.
        const now = locationRef.current;
        if (now.storageId === storageId && now.parent === parent) await refresh();
        void refreshStorages().catch(() => { });
    }, [addTransfers, runTransfer, refresh, refreshStorages, pathStack, patchTransfer]);

    // ------------------------------------------------------- sorting, selection

    // Files matching the search, then how many of each type they hold.
    const searchedFiles = useMemo(() => {
        const query = searchQuery.toLowerCase();
        return files.filter(f => f.filename.toLowerCase().includes(query));
    }, [files, searchQuery]);

    const typeCounts = useMemo(() => {
        const counts: Record<FileKind, number> = { folder: 0, image: 0, video: 0, audio: 0, document: 0, other: 0 };
        for (const file of searchedFiles) counts[getFileKind(file)]++;
        return counts;
    }, [searchedFiles]);

    const filteredFiles = useMemo(() => {
        return searchedFiles
            .filter(f => typeFilter === 'all' || getFileKind(f) === typeFilter)
            .sort((a, b) => {
                const aIsFolder = isFolder(a);
                const bIsFolder = isFolder(b);
                if (aIsFolder !== bIsFolder) return aIsFolder ? -1 : 1;

                let comparison = 0;
                switch (sortBy) {
                    case 'name':
                        comparison = a.filename.localeCompare(b.filename, undefined, { numeric: true });
                        break;
                    case 'size':
                        comparison = a.compressedSize - b.compressedSize;
                        break;
                    case 'date':
                        comparison = a.dateModified.localeCompare(b.dateModified);
                        break;
                }
                return sortOrder === 'asc' ? comparison : -comparison;
            });
    }, [searchedFiles, typeFilter, sortBy, sortOrder]);

    const toggleFileSelection = useCallback((handle: number, index: number, event?: React.MouseEvent) => {
        if (event?.shiftKey && lastSelectedIndex !== null) {
            // Shift selection: select range
            const start = Math.min(lastSelectedIndex, index);
            const end = Math.max(lastSelectedIndex, index);
            const newSelection = new Set(selectedFiles);
            for (let i = start; i <= end; i++) {
                if (filteredFiles[i]) newSelection.add(filteredFiles[i].handle);
            }
            setSelectedFiles(newSelection);
        } else if (event?.ctrlKey || event?.metaKey) {
            // Ctrl/Cmd selection: toggle single item
            const newSelection = new Set(selectedFiles);
            if (!newSelection.delete(handle)) newSelection.add(handle);
            setSelectedFiles(newSelection);
            setLastSelectedIndex(index);
        } else {
            // Normal click: select only this item
            setSelectedFiles(new Set([handle]));
            setLastSelectedIndex(index);
        }
    }, [selectedFiles, lastSelectedIndex, filteredFiles]);

    const setSelection = useCallback((handles: number[]) => {
        setSelectedFiles(new Set(handles));
    }, []);

    const selectAll = useCallback(() => {
        setSelectedFiles(new Set(filteredFiles.map(f => f.handle)));
    }, [filteredFiles]);

    // -------------------------------------------------------------- mutations

    /** Applies `action` to each handle, then reloads the folder and reports any failures. */
    const mutate = useCallback(async (handles: number[], verb: string, action: (handle: number, storageId: number) => Promise<unknown>) => {
        const { storageId } = locationRef.current;
        if (storageId === null || handles.length === 0) return;

        setError(null);
        const failures: string[] = [];
        for (const handle of handles) {
            try {
                await action(handle, storageId);
            } catch (err) {
                console.error(err);
                failures.push(errorMessage(err));
            }
        }
        if (failures.length > 0) {
            const count = handles.length > 1 ? ` ${failures.length} of ${handles.length} items` : '';
            setError(`Failed to ${verb}${count}: ${failures[0]}`);
        }
        clearSelection();
        await refresh();
    }, [clearSelection, refresh]);

    const deleteFiles = useCallback(async (handles: number[]) => {
        await mutate(handles, 'delete', handle => mtpDevice.deleteObject(handle));
        void refreshStorages().catch(() => { });
    }, [mutate, refreshStorages]);

    const deleteSelected = useCallback(() => deleteFiles(Array.from(selectedFiles)), [deleteFiles, selectedFiles]);

    const renameFile = useCallback((handle: number, newName: string) =>
        mutate([handle], 'rename', (h, storageId) => {
            const name = newName.trim();
            const current = files.find(f => f.handle === h)?.filename;
            if (current !== undefined && nameKey(current) === nameKey(name)) {
                // Android would then list the one file twice, and deleting either entry deletes it.
                throw new Error('the phone cannot change only upper and lower case. Use a different name');
            }
            return new FolderNames(storageId).claim(locationRef.current.parent, name, () => mtpDevice.renameObject(h, name));
        }), [files, mutate]);

    /** Moves or copies items into a folder, refusing any whose name is already used there. */
    const transferInto = useCallback((
        handles: number[],
        targetParentHandle: number,
        verb: string,
        action: (handle: number, storageId: number, target: number) => Promise<unknown>,
    ) => {
        let names: FolderNames | null = null;
        return mutate(handles, verb, async (handle, storageId) => {
            const item = files.find(f => f.handle === handle);
            if (!item) throw new Error('the item is no longer in this folder');
            names ??= new FolderNames(storageId);
            await names.claim(targetParentHandle, item.filename, () => action(handle, storageId, targetParentHandle));
        });
    }, [files, mutate]);

    const moveFiles = useCallback((handles: number[], targetParentHandle: number) =>
        transferInto(
            // A folder cannot be moved into itself.
            handles.filter(handle => handle !== targetParentHandle),
            targetParentHandle,
            'move',
            (handle, storageId, target) => mtpDevice.moveObject(handle, storageId, target),
        ), [transferInto]);

    const copyFiles = useCallback((handles: number[], targetParentHandle: number) =>
        transferInto(handles, targetParentHandle, 'copy',
            (handle, storageId, target) => mtpDevice.copyObject(handle, storageId, target)), [transferInto]);

    const createNewFolder = useCallback(async (name: string) => {
        const { storageId, parent } = locationRef.current;
        if (storageId === null) return;
        const folderName = name.trim();
        setError(null);
        try {
            await new FolderNames(storageId).claim(parent, folderName, () => mtpDevice.createFolder(folderName, parent, storageId));
        } catch (err) {
            console.error(err);
            setError(`Failed to create folder: ${errorMessage(err)}`);
        }
        await refresh();
    }, [refresh]);

    // A paused upload sits in the middle of an MTP transaction, so the device can do nothing else.
    const isDeviceHeldByPausedUpload = transfers.some(t => t.direction === 'upload' && t.status === 'paused');

    return {
        isSupported,
        phase,
        phoneRestarted,
        heldByOtherTab,
        takeOverPhone,
        isConnected: phase === 'ready',
        isConnecting: phase === 'opening',
        cancelConnect,
        isLoadingFiles,
        loadProgress,
        deviceName,
        files: filteredFiles,
        connect,
        disconnect,
        navigate,
        navigateUp,
        navigateToPathIndex,
        downloadFile,
        uploadFiles,
        loadThumbnail,
        thumbnails,
        error,
        clearError,
        currentPath: pathStack,
        searchQuery,
        setSearchQuery,
        sortBy,
        setSortBy,
        sortOrder,
        setSortOrder,
        viewMode,
        setViewMode,
        typeFilter,
        setTypeFilter,
        typeCounts,
        openTransfer,
        openPhoneFolder,
        transfers,
        goBack,
        goForward,
        goHome,
        canGoBack: nav.index > 0,
        canGoForward: nav.index < nav.stacks.length - 1,
        pauseTransfer,
        resumeTransfer,
        cancelTransfer,
        isDeviceHeldByPausedUpload,
        selectedFiles,
        toggleFileSelection,
        setSelection,
        clearSelection,
        selectAll,
        deleteSelected,
        deleteFiles,
        renameFile,
        moveFiles,
        copyFiles,
        createNewFolder,
        downloadMultiple,
        storages,
        currentStorageId,
        selectStorage,
        currentParentHandle,
        refresh,
    };
}

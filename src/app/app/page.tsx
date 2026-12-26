'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  CornerLeftUp,
  HardDrive,
  Download,
  Trash2,
  Pencil,
  X,
  FolderPlus,
  Upload,
  Search,
  LayoutGrid,
  List,
  ArrowUp,
  ArrowDown,
  Loader2,
  AlertCircle,
  FolderOpen,
  FolderInput,
  CheckSquare,
  Unplug,
  RefreshCw,
  FolderUp,
  Check,
} from 'lucide-react';
import { useMtp, type ConnectionPhase } from '@/hooks/use-mtp';
import { MtpObjectInfo } from '@/lib/mtp/mtp-device';
import { MtpObjectFormat } from '@/lib/mtp/constants';
import { FileItem } from '@/components/FileItem';
import { TransferBubble } from '@/components/TransferBubble';
import { TransferScene } from '@/components/orbit/TransferScene';
import { formatBytes, formatMtpDate } from '@/utils/format';
import { entriesFromDrop } from '@/utils/drop';
import { TYPE_FILTERS } from '@/utils/file-kind';

const isFolder = (file: MtpObjectInfo) => file.format === MtpObjectFormat.Association;

/** True when the event comes from a field the user is typing in. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

const iconButton = 'grid size-8 place-items-center rounded-full text-approach-dim transition-colors hover:bg-void-raised hover:text-approach disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-approach-dim';
const toolButton = 'inline-flex h-9 items-center gap-2 rounded-full border border-horizon px-4 text-[0.8125rem] text-approach-dim transition-colors hover:border-approach-faint hover:text-approach';
const segment = 'inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs transition-colors';
const menuItem = 'flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm text-approach-dim hover:bg-horizon/70 hover:text-approach';
const dialogButton = 'inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full text-sm transition-colors';

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-void/70 p-4 backdrop-blur-[2px]" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={clsx('panel-orbit !bg-void-raised w-full p-6 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.95)] animate-in fade-in zoom-in-95 duration-200', wide ? 'max-w-lg' : 'max-w-md')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <h2 className="font-display text-xl font-light text-approach">{title}</h2>
          <button onClick={onClose} className={iconButton} aria-label="Close">
            <X className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function NameDialog({ title, initialName, placeholder, confirmLabel, onSubmit, onClose }: {
  title: string;
  initialName: string;
  placeholder: string;
  confirmLabel: string;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initialName);
  const trimmed = name.trim();
  // MTP names are single path components.
  const hasSlash = /[\\/]/.test(trimmed);
  const isValid = trimmed.length > 0 && !hasSlash;

  return (
    <Modal title={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!isValid) return;
          onSubmit(trimmed);
          onClose();
        }}
      >
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="h-11 w-full rounded-lg border border-horizon bg-void px-4 text-approach outline-none transition-colors focus:border-ring"
          placeholder={placeholder}
          maxLength={254}
          autoFocus
          onFocus={(e) => {
            // Select the name without its extension, as Finder does.
            const dot = e.target.value.lastIndexOf('.');
            e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length);
          }}
        />
        {hasSlash && <p className="mt-2 text-sm text-recession-soft">Names can&apos;t contain / or \.</p>}
        <div className="mt-6 flex gap-3">
          <button type="button" onClick={onClose} className={clsx(dialogButton, 'border border-horizon text-approach-dim hover:text-approach')}>
            Cancel
          </button>
          <button type="submit" disabled={!isValid} className={clsx(dialogButton, 'bg-ring font-medium text-void hover:bg-[#ffd47a] disabled:opacity-40')}>
            {confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface Band { x0: number; y0: number; x1: number; y1: number }

type StepState = 'done' | 'current' | 'upcoming';

const CONNECT_STEPS: { title: string; hint: string }[] = [
  { title: 'Plug in and unlock your phone', hint: 'Use a cable that carries data, not one made only for charging.' },
  { title: 'Press Connect phone and pick it', hint: 'Chrome lists the phones it can see. Choose yours, then Connect.' },
  { title: 'Choose File transfer on the phone', hint: 'Pull down the notifications, tap the USB one, then File transfer.' },
];

function stepStates(phase: ConnectionPhase): StepState[] {
  if (phase === 'idle') return ['current', 'current', 'upcoming'];
  if (phase === 'opening') return ['done', 'done', 'current'];
  return ['done', 'done', 'current'];
}

/** The three steps to a connected phone, ticking off as the phone gets there. */
function ConnectSteps({ phase }: { phase: ConnectionPhase }) {
  const states = stepStates(phase);
  return (
    <ol className="mt-8 w-full space-y-1 text-left">
      {CONNECT_STEPS.map((step, i) => {
        const state = states[i];
        return (
          <li
            key={step.title}
            aria-current={state === 'current' && i === 2 ? 'step' : undefined}
            className={clsx(
              'flex gap-4 rounded-xl px-4 py-3 transition-colors duration-500',
              state === 'current' && i === 2 && 'bg-ring/[0.06] ring-1 ring-ring/30',
            )}
          >
            <span
              className={clsx(
                'mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border font-mono text-[0.6875rem] transition-colors duration-500',
                state === 'done' && 'border-ring bg-ring text-void',
                state === 'current' && 'border-approach-dim text-approach',
                state === 'upcoming' && 'border-horizon text-approach-faint',
              )}
            >
              {state === 'done' ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
              <span className="sr-only">{state === 'done' ? ' (done)' : ''}</span>
            </span>
            <span className="min-w-0">
              <span
                className={clsx(
                  'block text-[0.9375rem] transition-colors duration-500',
                  state === 'done' ? 'text-approach-faint line-through decoration-horizon' : state === 'current' ? 'text-approach' : 'text-approach-faint',
                )}
              >
                {step.title}
              </span>
              {state !== 'done' && <span className="mt-0.5 block text-sm leading-relaxed text-approach-dim">{step.hint}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Help for the usual reasons a phone does not show up. */
function ConnectTroubleshooting() {
  return (
    <details className="group mt-6 w-full text-left text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 text-approach-dim transition-colors hover:text-approach [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 transition-transform group-open:rotate-90" />
        Phone not showing up?
      </summary>
      <ul className="mt-3 space-y-2.5 px-4 pl-10 leading-relaxed text-approach-dim marker:text-approach-faint [&>li]:list-disc">
        <li>Try another cable or USB port. Many cables only charge.</li>
        <li>Keep the phone unlocked with the screen on while it connects.</li>
        <li>
          Quit other apps that use the phone: Photos, Image Capture, Preview, Android File Transfer, OpenMTP, Android
          Studio. Then unplug the phone and plug it back in. If you use adb, run{' '}
          <code className="font-mono text-approach">adb kill-server</code>.
        </li>
        <li>Samsung and some others ask &ldquo;Allow access to phone data?&rdquo; on the phone. Tap Allow.</li>
      </ul>
    </details>
  );
}

/** A small gold pulse that says the app is still watching. */
function LiveDot() {
  return (
    <span className="relative flex size-2.5 shrink-0" aria-hidden="true">
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-ring opacity-60" />
      <span className="relative inline-flex size-2.5 rounded-full bg-ring" />
    </span>
  );
}

export default function Home() {
  const {
    isSupported, isConnected, isConnecting, phase, phoneRestarted, cancelConnect, heldByOtherTab, takeOverPhone, files, connect, disconnect, navigate, navigateUp, navigateToPathIndex,
    downloadFile, uploadFiles, currentPath, error, clearError, isLoadingFiles, loadProgress, deviceName,
    searchQuery, setSearchQuery, sortBy, setSortBy, loadThumbnail, thumbnails, sortOrder, setSortOrder, transfers,
    goBack, goForward, goHome, canGoBack, canGoForward, pauseTransfer, resumeTransfer, cancelTransfer,
    isDeviceHeldByPausedUpload, viewMode, setViewMode, selectedFiles, toggleFileSelection, setSelection,
    clearSelection, selectAll, deleteFiles, renameFile, moveFiles, createNewFolder, downloadMultiple,
    storages, currentStorageId, selectStorage, refresh,
    typeFilter, setTypeFilter, typeCounts, openTransfer, openPhoneFolder,
  } = useMtp();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const fileListRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);

  const [renameTarget, setRenameTarget] = useState<MtpObjectInfo | null>(null);
  const [showCreateFolderDialog, setShowCreateFolderDialog] = useState(false);
  const [deleteTargets, setDeleteTargets] = useState<MtpObjectInfo[] | null>(null);
  const [detailsFile, setDetailsFile] = useState<MtpObjectInfo | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; file: MtpObjectInfo | null } | null>(null);
  const [dragOverHandle, setDragOverHandle] = useState<number | null>(null);
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const [band, setBand] = useState<Band | null>(null);
  const [connectEnergy, setConnectEnergy] = useState(0);

  const isDialogOpen = renameTarget !== null || showCreateFolderDialog || deleteTargets !== null || detailsFile !== null;
  const currentStorage = storages.find(s => s.id === currentStorageId);
  const folderName = currentPath.at(-1)?.name ?? currentStorage?.name ?? 'Phone';

  const closeDialogs = () => {
    setRenameTarget(null);
    setShowCreateFolderDialog(false);
    setDeleteTargets(null);
    setDetailsFile(null);
  };

  const requestDelete = (targets: MtpObjectInfo[]) => {
    if (targets.length > 0) setDeleteTargets(targets);
  };

  const selectedItems = () => files.filter(f => selectedFiles.has(f.handle));

  // Keyboard shortcuts
  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (contextMenu) setContextMenu(null);
      else if (isDialogOpen) closeDialogs();
      else clearSelection();
      return;
    }
    // Leave every other key to dialogs and text fields.
    if (!isConnected || isDialogOpen || isTypingTarget(e.target)) return;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      selectAll();
    } else if ((e.key === 'Delete' || (e.key === 'Backspace' && e.metaKey)) && selectedFiles.size > 0) {
      e.preventDefault();
      requestDelete(selectedItems());
    }
  });

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => onKeyDown(e);
    const closeContextMenu = () => setContextMenu(null);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('click', closeContextMenu);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('click', closeContextMenu);
    };
  }, []);

  // Drag and drop upload. Dragging items within the list must not trigger the upload overlay.
  const carriesFiles = (e: React.DragEvent) => e.dataTransfer.types.includes('Files');

  const handleDragEnter = (e: React.DragEvent) => {
    if (!carriesFiles(e)) return;
    e.preventDefault();
    dragDepthRef.current++;
    setIsFileDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (carriesFiles(e)) e.preventDefault();
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!carriesFiles(e)) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsFileDragOver(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    if (!carriesFiles(e)) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsFileDragOver(false);
    const entries = await entriesFromDrop(e.dataTransfer);
    await uploadFiles(entries);
  };

  // Rubber-band selection, started by dragging on empty space.
  const handleBandStart = (e: React.MouseEvent) => {
    if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey) return;
    if ((e.target as HTMLElement).closest('[data-handle], button, input, a')) return;

    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;

    const onMove = (ev: MouseEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 4 && Math.abs(ev.clientY - y0) < 4) return;
      moved = true;
      setBand({ x0, y0, x1: ev.clientX, y1: ev.clientY });

      const left = Math.min(x0, ev.clientX), right = Math.max(x0, ev.clientX);
      const top = Math.min(y0, ev.clientY), bottom = Math.max(y0, ev.clientY);
      const hits: number[] = [];
      fileListRef.current?.querySelectorAll<HTMLElement>('[data-handle]').forEach(el => {
        const r = el.getBoundingClientRect();
        if (r.left < right && r.right > left && r.top < bottom && r.bottom > top) hits.push(Number(el.dataset.handle));
      });
      setSelection(hits);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setBand(null);
      if (!moved) clearSelection();
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const fileInputs = (
    <>
      <input
        type="file"
        multiple
        className="hidden"
        ref={fileInputRef}
        onChange={(e) => {
          if (e.target.files) uploadFiles(e.target.files);
          e.target.value = ''; // allow picking the same files again
        }}
      />
      <input
        type="file"
        webkitdirectory=""
        className="hidden"
        ref={folderInputRef}
        onChange={(e) => {
          if (e.target.files) uploadFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </>
  );

  // ——— Not connected: the disk waits for a phone ———
  if (!isConnected) {
    return (
      <main className="relative flex min-h-svh flex-col overflow-hidden bg-void text-approach">
        <header className="relative z-10 flex h-16 items-center px-6">
          <Link href="/" className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="" className="h-7 w-auto" />
            <span className="font-display text-sm font-light tracking-[0.42em]">WEBMTP</span>
          </Link>
        </header>

        <div className="relative flex flex-1 flex-col items-center justify-center gap-6 px-6 pb-16 lg:flex-row lg:gap-16">
          <div className="pointer-events-none relative aspect-[10/9] w-[min(92vw,30rem)] shrink-0 lg:w-[min(46vw,36rem)]" aria-hidden="true">
            <TransferScene mode="waiting" energy={phase !== 'idle' ? 1 : connectEnergy} className="size-full" />
          </div>

          <div className="relative flex w-full max-w-md flex-col items-center text-center lg:items-start lg:text-left">
            {!isSupported ? (
              <>
                <h1 className="font-display text-[2.5rem] font-extralight leading-tight">This browser can&apos;t reach USB</h1>
                <p className="mt-4 leading-relaxed text-approach-dim">
                  WebMTP needs WebUSB. Open this page in Chrome, Edge or Opera on your Mac.
                </p>
              </>
            ) : phase === 'needs-file-transfer' ? (
              <>
                <h1 className="font-display text-[2.5rem] font-extralight leading-tight">One tap on your phone</h1>
                <p className="mt-4 leading-relaxed text-approach-dim">
                  {deviceName ? <span className="text-approach">{deviceName}</span> : 'Your phone'} is plugged in. Unlock it and
                  choose <span className="text-approach">File transfer</span> in the USB notification.
                </p>
                <ConnectSteps phase={phase} />
                <p role="status" className="mt-6 flex items-center gap-3 text-sm text-approach-dim">
                  <LiveDot />
                  {phoneRestarted ? 'Your phone is switching modes…' : 'Waiting for your phone. Your files open on their own.'}
                </p>
                {phoneRestarted && (
                  <div className="mt-6 flex flex-col items-center gap-3">
                    <p className="text-sm leading-relaxed text-approach-dim">
                      Nothing after a few seconds? Chrome may need you to pick the phone again.
                    </p>
                    <button onClick={connect} className="pill-orbit h-12 px-7 text-[0.6875rem]">
                      Pick phone again
                    </button>
                  </div>
                )}
                <button
                  onClick={() => void cancelConnect()}
                  className="mt-6 text-sm text-approach-faint underline decoration-horizon underline-offset-4 transition-colors hover:text-approach"
                >
                  Cancel
                </button>
              </>
            ) : (
              <>
                <h1 className="font-display text-[2.5rem] font-extralight leading-tight">
                  {isConnecting ? `Opening ${deviceName || 'your phone'}…` : 'Connect your phone'}
                </h1>
                {isConnecting ? (
                  <p className="mt-4 leading-relaxed text-approach-dim">Reading its storage. Keep the phone unlocked.</p>
                ) : (
                  <ConnectSteps phase={phase} />
                )}
                <button
                  onClick={connect}
                  disabled={isConnecting}
                  data-live={isConnecting}
                  onPointerEnter={() => setConnectEnergy(1)}
                  onPointerLeave={() => setConnectEnergy(0)}
                  className="pill-orbit mt-8 h-14 pl-8 pr-2.5 text-xs"
                >
                  <span>{isConnecting ? 'Connecting' : 'Connect phone'}</span>
                  <span className="grid size-9 place-items-center rounded-full border border-ring/70 text-ring" aria-hidden="true">
                    {isConnecting ? <Loader2 className="size-4 animate-spin" /> : <span className="ring-dot !size-3" />}
                  </span>
                </button>
                {!isConnecting && <ConnectTroubleshooting />}
              </>
            )}
            {heldByOtherTab && (
              <div role="alert" className="mt-8 w-full rounded-xl border border-ring/30 bg-ring/[0.06] px-4 py-3 text-sm leading-relaxed">
                <p className="text-approach">Your phone is open in another WebMTP tab.</p>
                <p className="mt-1 text-approach-dim">Only one tab can use it at a time. Switch to that tab, or move the phone here.</p>
                <button onClick={() => void takeOverPhone()} className="pill-orbit mt-4 h-11 px-6 text-[0.6875rem]">
                  Use phone here
                </button>
              </div>
            )}
            {error && (
              <div role="alert" className="mt-8 flex w-full items-start gap-2.5 rounded-xl border border-recession/30 bg-recession/[0.06] px-4 py-3 text-left text-sm leading-relaxed text-recession-soft">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span className="flex-1">{error}</span>
                <button onClick={clearError} aria-label="Dismiss" className="-m-1 p-1 text-recession-soft/70 hover:text-recession-soft">
                  <X className="size-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </main>
    );
  }

  // ——— Connected: the file browser ———
  return (
    <main className="flex min-h-svh flex-col bg-void text-approach">
      {fileInputs}

      <header className="sticky top-0 z-40 border-b border-horizon/80 bg-void/90 backdrop-blur-md">
        {/* Row 1: where you are */}
        <div className="flex h-14 items-center gap-3 px-4 sm:px-6">
          <Link href="/" className="mr-2 flex shrink-0 items-center gap-2.5" title="WebMTP home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="WebMTP" className="h-6 w-auto" />
          </Link>

          <nav className="flex shrink-0 items-center" aria-label="History">
            <button onClick={goBack} disabled={!canGoBack} className={iconButton} title="Back" aria-label="Back">
              <ChevronLeft className="size-[1.1rem]" />
            </button>
            <button onClick={goForward} disabled={!canGoForward} className={iconButton} title="Forward" aria-label="Forward">
              <ChevronRight className="size-[1.1rem]" />
            </button>
            <button onClick={navigateUp} disabled={currentPath.length === 0} className={iconButton} title="Enclosing folder" aria-label="Enclosing folder">
              <CornerLeftUp className="size-4" />
            </button>
          </nav>

          {/* Path */}
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden text-sm" aria-label="Path">
            {storages.length > 1 ? (
              <label className="relative flex shrink-0 items-center">
                <HardDrive className="pointer-events-none absolute left-2.5 size-3.5 text-disk-bright" />
                <select
                  value={currentStorageId ?? ''}
                  onChange={(e) => selectStorage(Number(e.target.value))}
                  className="h-8 max-w-[16rem] appearance-none rounded-full bg-transparent pl-8 pr-7 text-approach outline-none hover:bg-void-raised"
                  title="Storage"
                >
                  {storages.map(storage => (
                    <option key={storage.id} value={storage.id} className="bg-void-raised">{storage.name}</option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 size-3 text-approach-faint" />
              </label>
            ) : (
              <button
                onClick={goHome}
                className={clsx('flex h-8 shrink-0 items-center gap-2 rounded-full px-2.5 hover:bg-void-raised', currentPath.length === 0 ? 'text-approach' : 'text-approach-dim')}
              >
                <HardDrive className="size-3.5 text-disk-bright" />
                <span>{currentStorage?.name || 'Phone'}</span>
              </button>
            )}
            {currentPath.map((folder, i) => (
              <div key={folder.handle} className="flex min-w-0 items-center gap-1">
                <ChevronRight className="size-3.5 shrink-0 text-approach-faint" />
                <button
                  onClick={() => navigateToPathIndex(i)}
                  className={clsx(
                    'h-8 max-w-[11rem] truncate rounded-full px-2.5 hover:bg-void-raised',
                    i === currentPath.length - 1 ? 'text-approach' : 'text-approach-dim',
                  )}
                >
                  {folder.name}
                </button>
              </div>
            ))}
          </div>

          {/* Device */}
          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden items-center gap-2.5 text-xs text-approach-dim lg:flex" title={deviceName}>
              <span className="relative grid size-2.5 place-items-center">
                <span className="absolute size-2.5 animate-ping rounded-full bg-ring/40 motion-reduce:hidden" />
                <span className="size-1.5 rounded-full bg-ring" />
              </span>
              <span className="max-w-[10rem] truncate">{deviceName}</span>
              {currentStorage && currentStorage.capacity > 0 && (
                <span className="font-mono text-approach-faint">{formatBytes(currentStorage.freeSpace, 1)} free</span>
              )}
            </span>
            <button onClick={disconnect} className={iconButton} title="Disconnect phone" aria-label="Disconnect phone">
              <Unplug className="size-4" />
            </button>
          </div>
        </div>

        {/* Row 2: what you can do */}
        <div className="flex h-14 items-center gap-3 border-t border-horizon/50 px-4 sm:px-6">
          {selectedFiles.size > 0 ? (
            <div className="flex items-center gap-2 animate-in fade-in duration-150">
              <span className="mr-1 inline-flex h-9 items-center gap-2 rounded-full bg-ring/10 px-4 text-[0.8125rem] text-ring">
                <span className="font-mono">{selectedFiles.size}</span> selected
              </span>
              <button onClick={() => downloadMultiple(Array.from(selectedFiles))} className={clsx(toolButton, 'hover:!border-disk-bright hover:!text-disk-bright')}>
                <Download className="size-3.5" /> <span className="max-sm:hidden">Download</span>
              </button>
              {selectedFiles.size === 1 && (
                <button onClick={() => setRenameTarget(selectedItems()[0] ?? null)} className={toolButton}>
                  <Pencil className="size-3.5" /> <span className="max-sm:hidden">Rename</span>
                </button>
              )}
              <button onClick={() => requestDelete(selectedItems())} className={clsx(toolButton, 'hover:!border-recession hover:!text-recession-soft')}>
                <Trash2 className="size-3.5" /> <span className="max-sm:hidden">Delete</span>
              </button>
              <button onClick={clearSelection} className={iconButton} title="Clear selection" aria-label="Clear selection">
                <X className="size-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button onClick={() => fileInputRef.current?.click()} className={clsx(toolButton, 'hover:!border-recession hover:!text-recession-soft')} title="Send files to the phone">
                <Upload className="size-3.5" /> <span className="max-sm:hidden">Send files</span>
              </button>
              <button onClick={() => folderInputRef.current?.click()} className={clsx(toolButton, 'max-md:hidden')} title="Send a folder to the phone">
                <FolderUp className="size-3.5" /> Send folder
              </button>
              <button onClick={() => setShowCreateFolderDialog(true)} className={toolButton} title="New folder">
                <FolderPlus className="size-3.5" /> <span className="max-sm:hidden">New folder</span>
              </button>
            </div>
          )}

          <div className="ml-auto flex items-center gap-2">
            <label className="relative hidden sm:block">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-approach-faint" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search"
                aria-label="Search this folder"
                className="h-9 w-44 rounded-full border border-horizon bg-transparent pl-8 pr-3 text-[0.8125rem] text-approach outline-none transition-[width,border-color] duration-300 ease-out focus:w-60 focus:border-ring"
              />
            </label>

            <div className="flex h-9 items-center rounded-full border border-horizon p-0.5" role="group" aria-label="Sort">
              {(['name', 'date', 'size'] as const).map((key) => (
                <button
                  key={key}
                  onClick={() => {
                    if (sortBy === key) {
                      setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
                    } else {
                      setSortBy(key);
                      // Names read best A to Z; dates and sizes are most useful newest/largest first.
                      setSortOrder(key === 'name' ? 'asc' : 'desc');
                    }
                  }}
                  aria-pressed={sortBy === key}
                  className={clsx(segment, sortBy === key ? 'bg-horizon text-approach' : 'text-approach-faint hover:text-approach')}
                >
                  {key.charAt(0).toUpperCase() + key.slice(1)}
                  {sortBy === key && (sortOrder === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                </button>
              ))}
            </div>

            <div className="flex h-9 items-center rounded-full border border-horizon p-0.5" role="group" aria-label="View">
              <button onClick={() => setViewMode('grid')} aria-pressed={viewMode === 'grid'} className={clsx(segment, '!px-2', viewMode === 'grid' ? 'bg-horizon text-approach' : 'text-approach-faint hover:text-approach')} title="Icons">
                <LayoutGrid className="size-3.5" />
              </button>
              <button onClick={() => setViewMode('list')} aria-pressed={viewMode === 'list'} className={clsx(segment, '!px-2', viewMode === 'list' ? 'bg-horizon text-approach' : 'text-approach-faint hover:text-approach')} title="List">
                <List className="size-3.5" />
              </button>
            </div>

            <button onClick={refresh} disabled={isLoadingFiles} className={iconButton} title="Refresh" aria-label="Refresh">
              <RefreshCw className={clsx('size-4', isLoadingFiles && 'animate-spin')} />
            </button>
          </div>
        </div>
      </header>

      <div
        className="relative flex-1 select-none px-4 pb-28 pt-6 sm:px-6"
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onMouseDown={handleBandStart}
        onContextMenu={(e) => {
          e.preventDefault();
          setContextMenu({ x: e.clientX, y: e.clientY, file: null });
        }}
      >
        {error && (
          <div role="alert" className="mb-5 flex items-start gap-3 rounded-xl border border-recession/40 bg-recession/[0.06] px-4 py-3 text-sm">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-recession-soft" />
            <p className="flex-1 leading-relaxed text-approach">{error}</p>
            <button onClick={clearError} className="text-approach-faint hover:text-approach" aria-label="Dismiss">
              <X className="size-4" />
            </button>
          </div>
        )}

        {isDeviceHeldByPausedUpload && (
          <div className="mb-5 flex items-start gap-3 rounded-xl border border-ring/40 bg-ring/[0.06] px-4 py-3 text-sm">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-ring" />
            <p className="leading-relaxed text-approach">
              An upload is paused. The phone can&apos;t browse or transfer anything else until you resume or cancel it.
            </p>
          </div>
        )}

        {isLoadingFiles ? (
          <div className="flex flex-col items-center justify-center gap-4 py-32 text-approach-faint">
            <Loader2 className="size-6 animate-spin text-ring" />
            <p className="font-mono text-xs">
              {loadProgress && loadProgress.total > 25 ? `Reading ${loadProgress.done} of ${loadProgress.total} items` : 'Reading folder'}
            </p>
          </div>
        ) : (
          <>
          {(() => {
            const total = Object.values(typeCounts).reduce((a, b) => a + b, 0);
            const shown = TYPE_FILTERS.filter(f => f.value === 'all' || f.value === typeFilter || typeCounts[f.value] > 0);
            // A filter only helps when the folder holds more than one kind of thing.
            if (shown.length <= 2 && typeFilter === 'all') return null;
            return (
              <div className="mb-5 flex flex-wrap items-center gap-2" role="group" aria-label="Show only">
                {shown.map(({ value, label }) => {
                  const count = value === 'all' ? total : typeCounts[value];
                  const active = typeFilter === value;
                  return (
                    <button
                      key={value}
                      onClick={() => {
                        setTypeFilter(value);
                        clearSelection();
                      }}
                      aria-pressed={active}
                      className={clsx(
                        'inline-flex h-8 items-center gap-2 rounded-full border px-3.5 text-[0.8125rem] transition-colors',
                        active
                          ? 'border-ring/60 bg-ring/10 text-ring'
                          : 'border-horizon text-approach-dim hover:border-approach-faint hover:text-approach',
                      )}
                    >
                      {label}
                      <span className={clsx('font-mono text-[0.6875rem]', active ? 'text-ring/80' : 'text-approach-faint')}>{count}</span>
                    </button>
                  );
                })}
              </div>
            );
          })()}
          {files.length === 0 ? (
          <div className="mx-auto flex max-w-sm flex-col items-center py-28 text-center">
            {typeFilter !== 'all' ? (
              <>
                <Search className="size-8 text-approach-faint" strokeWidth={1.25} />
                <p className="mt-5 font-display text-2xl font-light">
                  No {TYPE_FILTERS.find(f => f.value === typeFilter)?.label.toLowerCase()} {searchQuery ? `matching “${searchQuery}”` : 'in this folder'}
                </p>
                <button onClick={() => setTypeFilter('all')} className={clsx(toolButton, 'mt-6')}>Show everything</button>
              </>
            ) : searchQuery ? (
              <>
                <Search className="size-8 text-approach-faint" strokeWidth={1.25} />
                <p className="mt-5 font-display text-2xl font-light">Nothing matches “{searchQuery}”</p>
                <button onClick={() => setSearchQuery('')} className={clsx(toolButton, 'mt-6')}>Clear search</button>
              </>
            ) : currentPath.length > 0 ? (
              <>
                <FolderOpen className="size-9 text-disk-bright" strokeWidth={1.1} />
                <p className="mt-5 font-display text-2xl font-light">{folderName} is empty</p>
                <p className="mt-2 text-sm text-approach-dim">Drop files here to send them to the phone.</p>
              </>
            ) : (
              <>
                <FolderOpen className="size-9 text-approach-faint" strokeWidth={1.1} />
                <p className="mt-5 font-display text-2xl font-light">No files showing</p>
                <ul className="mt-6 space-y-3 text-left text-sm leading-relaxed text-approach-dim">
                  <li>Unlock the phone and keep it unlocked while browsing.</li>
                  <li>Set USB mode to <span className="text-approach">File Transfer</span>, not Charging only.</li>
                  <li>If the phone asks to allow access to its data, allow it, then press refresh.</li>
                  <li>Still nothing? Try another cable or USB port.</li>
                </ul>
              </>
            )}
          </div>
        ) : (
          <>
            {viewMode === 'list' && (
              <div className="mb-1 grid grid-cols-[2.25rem_minmax(0,1fr)_6rem_7.5rem_2rem] gap-4 border-b border-horizon/60 px-3 pb-2 label-orbit !text-[0.625rem] text-approach-faint max-md:grid-cols-[2.25rem_minmax(0,1fr)_5rem_2rem]">
                <span />
                <span>Name</span>
                <span className="text-right">Size</span>
                <span className="max-md:hidden">Modified</span>
                <span />
              </div>
            )}
            <div
              ref={fileListRef}
              className={clsx(
                viewMode === 'grid'
                  ? 'grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-x-3 gap-y-5'
                  : 'flex flex-col',
              )}
            >
              {files.map((file, index) => (
                <FileItem
                  key={file.handle}
                  file={file}
                  index={index}
                  onNavigate={navigate}
                  onDownload={downloadFile}
                  loadThumbnail={loadThumbnail}
                  thumbnailUrl={thumbnails[file.handle]}
                  viewMode={viewMode}
                  isSelected={selectedFiles.has(file.handle)}
                  onSelect={toggleFileSelection}
                  onShowDetails={setDetailsFile}
                  onContextMenu={(e, target) => setContextMenu({ x: e.clientX, y: e.clientY, file: target })}
                  onFileDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move';
                    if (!selectedFiles.has(file.handle)) toggleFileSelection(file.handle, index);
                  }}
                  onDragOver={(e) => {
                    // Only folders accept items dragged within the list.
                    if (!isFolder(file) || carriesFiles(e)) return;
                    e.preventDefault();
                    setDragOverHandle(file.handle);
                  }}
                  onDragLeave={() => setDragOverHandle(null)}
                  onDrop={(e) => {
                    setDragOverHandle(null);
                    if (!isFolder(file) || carriesFiles(e)) return;
                    e.preventDefault();
                    if (selectedFiles.size > 0) moveFiles(Array.from(selectedFiles), file.handle);
                  }}
                  isDragOver={dragOverHandle === file.handle}
                />
              ))}
            </div>
            <p className="mt-10 text-center font-mono text-[0.6875rem] text-approach-faint">
              {files.length} {files.length === 1 ? 'item' : 'items'}
            </p>
          </>
          )}
          </>
        )}

        {/* Drop to send: files dragged in from the Mac leave for the phone, so ember. */}
        {isFileDragOver && (
          <div className="pointer-events-none fixed inset-x-4 bottom-4 top-[7.5rem] z-30 grid place-items-center rounded-2xl border border-dashed border-recession/70 bg-void/80 backdrop-blur-[2px] sm:inset-x-6">
            <div className="text-center">
              <Upload className="mx-auto size-7 text-recession-soft" strokeWidth={1.5} />
              <p className="mt-4 font-display text-2xl font-light">Send to {folderName}</p>
              <p className="mt-1.5 text-sm text-approach-dim">Release to copy these files to the phone</p>
            </div>
          </div>
        )}
      </div>

      {/* Rubber-band selection rectangle */}
      {band && (
        <div
          className="pointer-events-none fixed z-30 rounded-sm border border-ring/80 bg-ring/[0.07]"
          style={{
            left: Math.min(band.x0, band.x1),
            top: Math.min(band.y0, band.y1),
            width: Math.abs(band.x1 - band.x0),
            height: Math.abs(band.y1 - band.y0),
          }}
        />
      )}

      <TransferBubble
        transfers={transfers}
        onPause={pauseTransfer}
        onResume={resumeTransfer}
        onCancel={cancelTransfer}
        onOpen={(id) => void openTransfer(id)}
        onShowOnPhone={(transfer) => {
          if (transfer.phoneFolder) openPhoneFolder(transfer.phoneFolder.storageId, transfer.phoneFolder.path);
        }}
      />

      {renameTarget && (
        <NameDialog
          title="Rename"
          initialName={renameTarget.filename}
          placeholder="New name"
          confirmLabel="Rename"
          onSubmit={(name) => {
            if (name.trim() !== renameTarget.filename) renameFile(renameTarget.handle, name);
          }}
          onClose={() => setRenameTarget(null)}
        />
      )}

      {showCreateFolderDialog && (
        <NameDialog
          title={`New folder in ${folderName}`}
          initialName=""
          placeholder="Folder name"
          confirmLabel="Create"
          onSubmit={createNewFolder}
          onClose={() => setShowCreateFolderDialog(false)}
        />
      )}

      {deleteTargets && (
        <Modal title={deleteTargets.length === 1 ? 'Delete from phone?' : `Delete ${deleteTargets.length} items from phone?`} onClose={() => setDeleteTargets(null)}>
          <p className="leading-relaxed text-approach-dim">
            {deleteTargets.length === 1
              ? <><span className="break-all text-approach">{deleteTargets[0].filename}</span> will be permanently deleted from the phone.</>
              : 'The selected items will be permanently deleted from the phone.'}
            {deleteTargets.some(isFolder) && ' Folders are deleted with everything inside them.'}
            {' '}This can&apos;t be undone.
          </p>
          <div className="mt-7 flex gap-3">
            <button onClick={() => setDeleteTargets(null)} autoFocus className={clsx(dialogButton, 'border border-horizon text-approach-dim hover:text-approach')}>
              Keep
            </button>
            <button
              onClick={() => {
                deleteFiles(deleteTargets.map(f => f.handle));
                setDeleteTargets(null);
              }}
              className={clsx(dialogButton, 'bg-recession font-medium text-white hover:bg-[#ff5a3f]')}
            >
              <Trash2 className="size-4" />
              Delete
            </button>
          </div>
        </Modal>
      )}

      {/* Context Menu */}
      {contextMenu && (
        <div
          role="menu"
          className="panel-orbit !bg-void-raised fixed z-50 min-w-52 p-1.5 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.95)] animate-in fade-in zoom-in-95 duration-100"
          style={{ left: Math.min(contextMenu.x, window.innerWidth - 220), top: Math.min(contextMenu.y, window.innerHeight - 200) }}
          onMouseDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          {contextMenu.file ? (
            <>
              {isFolder(contextMenu.file) ? (
                <button onClick={() => navigate(contextMenu.file!)} className={menuItem}>
                  <FolderInput className="size-4" /> Open
                </button>
              ) : (
                <button onClick={() => downloadFile(contextMenu.file!)} className={menuItem}>
                  <Download className="size-4" /> Download to Mac
                </button>
              )}
              <button onClick={() => setRenameTarget(contextMenu.file)} className={menuItem}>
                <Pencil className="size-4" /> Rename
              </button>
              <div className="my-1 h-px bg-horizon" />
              <button
                onClick={() => {
                  const target = contextMenu.file!;
                  // Right-clicking inside a multi-selection acts on the whole selection.
                  requestDelete(selectedFiles.has(target.handle) && selectedFiles.size > 1 ? selectedItems() : [target]);
                }}
                className={clsx(menuItem, 'hover:!bg-recession/10 hover:!text-recession-soft')}
              >
                <Trash2 className="size-4" /> Delete…
              </button>
            </>
          ) : (
            <>
              <button onClick={() => fileInputRef.current?.click()} className={menuItem}>
                <Upload className="size-4" /> Send files here
              </button>
              <button onClick={() => setShowCreateFolderDialog(true)} className={menuItem}>
                <FolderPlus className="size-4" /> New folder
              </button>
              <button onClick={selectAll} className={menuItem}>
                <CheckSquare className="size-4" /> Select all
              </button>
            </>
          )}
        </div>
      )}

      {/* Details */}
      {detailsFile && (
        <Modal title={detailsFile.filename} onClose={() => setDetailsFile(null)} wide>
          {thumbnails[detailsFile.handle] && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={thumbnails[detailsFile.handle]} alt="" className="mb-6 max-h-64 w-full rounded-lg border border-horizon object-contain bg-void" />
          )}
          <dl className="divide-y divide-horizon/60 border-y border-horizon/60 text-sm">
            {[
              ['Kind', isFolder(detailsFile) ? 'Folder' : (detailsFile.filename.includes('.') ? `${detailsFile.filename.split('.').pop()!.toUpperCase()} file` : 'File')],
              ...(!isFolder(detailsFile) ? [['Size', formatBytes(detailsFile.compressedSize)]] : []),
              ...(detailsFile.dateModified ? [['Modified', formatMtpDate(detailsFile.dateModified)]] : []),
              ...(detailsFile.dateCreated ? [['Created', formatMtpDate(detailsFile.dateCreated)]] : []),
              ['Where', [currentStorage?.name ?? 'Phone', ...currentPath.map(p => p.name)].join(' / ')],
            ].map(([k, v]) => (
              <div key={k} className="grid grid-cols-[6rem_1fr] gap-4 py-2.5">
                <dt className="label-orbit !text-[0.625rem] pt-0.5 text-approach-faint">{k}</dt>
                <dd className="break-all text-approach">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-7 flex gap-3">
            <button onClick={() => setDetailsFile(null)} className={clsx(dialogButton, 'border border-horizon text-approach-dim hover:text-approach')}>
              Close
            </button>
            {!isFolder(detailsFile) && (
              <button
                onClick={() => {
                  downloadFile(detailsFile);
                  setDetailsFile(null);
                }}
                className={clsx(dialogButton, 'bg-disk font-medium text-white hover:bg-disk-bright hover:text-void')}
              >
                <Download className="size-4" />
                Download to Mac
              </button>
            )}
          </div>
        </Modal>
      )}
    </main>
  );
}

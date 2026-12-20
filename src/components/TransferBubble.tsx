import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Play, Pause, X, ArrowUpDown, ExternalLink, Smartphone } from 'lucide-react';
import { clsx } from 'clsx';
import { motion, AnimatePresence } from 'motion/react';
import { FileTransfer } from '@/hooks/use-mtp';
import { formatBytes } from '@/utils/format';

interface TransferBubbleProps {
    transfers: FileTransfer[];
    onPause: (id: string) => void;
    onResume: (id: string) => void;
    onCancel: (id: string) => void;
    /** Opens a finished download in a new tab. */
    onOpen: (id: string) => void;
    /** Browses to the phone folder a finished upload landed in. */
    onShowOnPhone: (transfer: FileTransfer) => void;
}

const ACTIVE: FileTransfer['status'][] = ['downloading', 'pending', 'paused', 'uploading'];

const percent = (t: FileTransfer) => t.total > 0 ? Math.min(100, (t.loaded / t.total) * 100) : 0;

/** Blue for files arriving on the Mac, ember for files leaving for the phone. */
const directionColor = (t: FileTransfer) => t.direction === 'upload' ? 'text-recession-soft' : 'text-disk-bright';
const directionBar = (t: FileTransfer) => t.direction === 'upload' ? 'bg-recession' : 'bg-disk-bright';

function statusLine(t: FileTransfer): string {
    switch (t.status) {
        case 'downloading':
        case 'uploading':
            return `${formatBytes(t.loaded)} of ${formatBytes(t.total)}${t.speed ? ` · ${formatBytes(t.speed)}/s` : ''}`;
        case 'paused': return `Paused at ${formatBytes(t.loaded)} of ${formatBytes(t.total)}`;
        case 'pending': return `Waiting · ${formatBytes(t.total)}`;
        case 'completed':
            if (t.direction === 'upload') return `Sent to phone · ${formatBytes(t.total)}`;
            return t.savedIn ? `Saved in ${t.savedIn} · ${formatBytes(t.total)}` : `Saved to Mac · ${formatBytes(t.total)}`;
        case 'cancelled': return 'Cancelled';
        case 'error': return 'Failed';
    }
}

export function TransferBubble({ transfers, onPause, onResume, onCancel, onOpen, onShowOnPhone }: TransferBubbleProps) {
    const [isOpen, setIsOpen] = useState(false);
    const activeTransfers = transfers.filter(t => ACTIVE.includes(t.status));

    if (transfers.length === 0) return null;

    const totalLoaded = activeTransfers.reduce((acc, t) => acc + t.loaded, 0);
    const totalSize = activeTransfers.reduce((acc, t) => acc + t.total, 0);
    const progress = totalSize > 0 ? (totalLoaded / totalSize) * 100 : 0;
    const isDownloading = activeTransfers.some(t => t.status === 'downloading');
    const isUploading = activeTransfers.some(t => t.status === 'uploading');
    const isRunning = isDownloading || isUploading;
    const isPaused = activeTransfers.some(t => t.status === 'paused') && !isRunning;

    const radius = 26;
    const circumference = 2 * Math.PI * radius;
    const strokeDashoffset = circumference - (progress / 100) * circumference;
    const ringColor = isPaused ? 'text-ring' : isUploading && !isDownloading ? 'text-recession' : 'text-disk-bright';

    return (
        <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-4 pointer-events-none">
            <AnimatePresence>
                {isOpen && (
                    <motion.div
                        initial={{ opacity: 0, y: 16, filter: 'blur(6px)' }}
                        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                        exit={{ opacity: 0, y: 16, filter: 'blur(6px)' }}
                        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                        className="pointer-events-auto panel-orbit !bg-void-raised w-[22rem] overflow-hidden shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)]"
                        role="dialog"
                        aria-label="Transfers"
                    >
                        <div className="flex items-center justify-between border-b border-horizon px-5 py-4">
                            <h3 className="label-orbit text-approach">Transfers</h3>
                            <div className="flex items-center gap-4">
                                <span className="font-mono text-xs text-approach-faint">{activeTransfers.length} active</span>
                                <button onClick={() => setIsOpen(false)} className="text-approach-faint hover:text-approach" aria-label="Close transfers">
                                    <X className="size-4" />
                                </button>
                            </div>
                        </div>
                        <ul className="max-h-96 overflow-y-auto divide-y divide-horizon/60">
                            {transfers.map((transfer) => {
                                const active = ACTIVE.includes(transfer.status);
                                const Arrow = transfer.direction === 'upload' ? ArrowUpRight : ArrowDownLeft;
                                return (
                                    <li key={transfer.id} className="px-5 py-3.5">
                                        <div className="flex items-start gap-3">
                                            <Arrow className={clsx('mt-0.5 size-4 shrink-0', directionColor(transfer))} strokeWidth={1.75} />
                                            <div className="min-w-0 flex-1">
                                                <p className="truncate text-sm text-approach" title={transfer.filename}>{transfer.filename}</p>
                                                <p className={clsx(
                                                    'mt-0.5 font-mono text-xs',
                                                    transfer.status === 'error' ? 'text-recession-soft'
                                                        : transfer.status === 'cancelled' ? 'text-approach-faint'
                                                            : transfer.status === 'paused' ? 'text-ring'
                                                                : 'text-approach-dim'
                                                )}>
                                                    {statusLine(transfer)}
                                                </p>
                                            </div>
                                            {active && (
                                                <div className="flex shrink-0 items-center gap-1">
                                                    {transfer.status === 'paused' ? (
                                                        <button onClick={() => onResume(transfer.id)} className="grid size-7 place-items-center rounded-full text-ring hover:bg-horizon" title="Resume" aria-label={`Resume ${transfer.filename}`}>
                                                            <Play className="size-3.5" />
                                                        </button>
                                                    ) : transfer.status !== 'pending' && (
                                                        <button onClick={() => onPause(transfer.id)} className="grid size-7 place-items-center rounded-full text-approach-dim hover:bg-horizon hover:text-approach" title="Pause" aria-label={`Pause ${transfer.filename}`}>
                                                            <Pause className="size-3.5" />
                                                        </button>
                                                    )}
                                                    <button onClick={() => onCancel(transfer.id)} className="grid size-7 place-items-center rounded-full text-approach-dim hover:bg-horizon hover:text-recession-soft" title="Cancel" aria-label={`Cancel ${transfer.filename}`}>
                                                        <X className="size-3.5" />
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                        {(active || transfer.status === 'cancelled') && (
                                            <div className="ml-7 mt-2.5 h-px bg-horizon">
                                                <div
                                                    className={clsx(
                                                        'h-px transition-[width] duration-500 ease-out',
                                                        transfer.status === 'paused' ? 'bg-ring' : transfer.status === 'cancelled' ? 'bg-approach-faint' : directionBar(transfer),
                                                    )}
                                                    style={{ width: `${percent(transfer)}%` }}
                                                />
                                            </div>
                                        )}
                                        {transfer.status === 'completed' && (transfer.canOpen || transfer.phoneFolder) && (
                                            <div className="ml-7 mt-2.5 flex gap-2">
                                                {transfer.canOpen && (
                                                    <button
                                                        onClick={() => onOpen(transfer.id)}
                                                        className="inline-flex h-7 items-center gap-1.5 rounded-full border border-horizon px-3 text-xs text-approach-dim transition-colors hover:border-disk-bright hover:text-disk-bright"
                                                        aria-label={`Open ${transfer.filename}`}
                                                    >
                                                        <ExternalLink className="size-3" /> Open
                                                    </button>
                                                )}
                                                {transfer.phoneFolder && (
                                                    <button
                                                        onClick={() => {
                                                            onShowOnPhone(transfer);
                                                            setIsOpen(false);
                                                        }}
                                                        className="inline-flex h-7 items-center gap-1.5 rounded-full border border-horizon px-3 text-xs text-approach-dim transition-colors hover:border-recession-soft hover:text-recession-soft"
                                                        aria-label={`Show ${transfer.filename} on the phone`}
                                                    >
                                                        <Smartphone className="size-3" /> Show on phone
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                        {transfer.error && (
                                            <p className="ml-7 mt-2 text-xs leading-relaxed text-recession-soft">{transfer.error}</p>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </motion.div>
                )}
            </AnimatePresence>

            <button
                onClick={() => setIsOpen(!isOpen)}
                aria-label={`Transfers${activeTransfers.length ? `, ${activeTransfers.length} active` : ''}`}
                aria-expanded={isOpen}
                className="group relative grid size-16 place-items-center pointer-events-auto"
            >
                <svg className="absolute inset-0 size-16 -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
                    <circle cx="32" cy="32" r={radius} stroke="currentColor" strokeWidth="1.5" fill="none" className="text-horizon" />
                    {(isRunning || isPaused) && (
                        <circle
                            cx="32" cy="32" r={radius}
                            stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round"
                            strokeDasharray={circumference}
                            strokeDashoffset={strokeDashoffset}
                            className={clsx(ringColor, 'transition-[stroke-dashoffset] duration-700 ease-out')}
                        />
                    )}
                </svg>
                <span className="relative grid size-12 place-items-center rounded-full bg-void-raised text-approach shadow-[0_10px_30px_-10px_rgba(0,0,0,0.9)] transition-colors group-hover:bg-shadow">
                    {isRunning || isPaused
                        ? <span className="font-mono text-xs">{Math.round(progress)}%</span>
                        : <ArrowUpDown className="size-4" strokeWidth={1.75} />}
                </span>
                {activeTransfers.length > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-ring px-1 font-mono text-[0.65rem] font-medium text-void">
                        {activeTransfers.length}
                    </span>
                )}
            </button>
        </div>
    );
}

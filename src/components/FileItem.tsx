import { memo, useRef, useEffect } from 'react';
import {
    Folder,
    Image as ImageIcon,
    Film,
    File as FileIcon,
    Check,
    Download
} from 'lucide-react';
import { clsx } from 'clsx';
import { MtpObjectInfo } from '@/lib/mtp/mtp-device';
import { MtpObjectFormat } from '@/lib/mtp/constants';
import { formatBytes, formatMtpDateShort } from '@/utils/format';

interface FileItemProps {
    file: MtpObjectInfo;
    index: number;
    onNavigate: (file: MtpObjectInfo) => void;
    onDownload: (file: MtpObjectInfo) => void;
    loadThumbnail: (file: MtpObjectInfo) => void;
    thumbnailUrl?: string;
    viewMode: 'list' | 'grid';
    isSelected: boolean;
    onSelect: (handle: number, index: number, event?: React.MouseEvent) => void;
    onShowDetails: (file: MtpObjectInfo) => void;
    onContextMenu: (e: React.MouseEvent, file: MtpObjectInfo) => void;
    onFileDragStart: (e: React.DragEvent) => void;
    onDragOver: (e: React.DragEvent) => void;
    onDragLeave: () => void;
    onDrop: (e: React.DragEvent) => void;
    isDragOver: boolean;
}

const IMAGE_FORMATS = new Set<number>([MtpObjectFormat.EXIF_JPEG, MtpObjectFormat.PNG, MtpObjectFormat.BMP, MtpObjectFormat.GIF]);
const VIDEO_FORMATS = new Set<number>([MtpObjectFormat.MPEG, MtpObjectFormat.AVI, MtpObjectFormat.WMV, MtpObjectFormat.MP4]);
const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'bmp', 'gif', 'webp', 'heic']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'webm', '3gp']);

type FileKind = 'folder' | 'image' | 'video' | 'file';

function getFileKind(file: MtpObjectInfo): FileKind {
    if (file.format === MtpObjectFormat.Association) return 'folder';
    const ext = file.filename.split('.').pop()?.toLowerCase() ?? '';
    if (IMAGE_FORMATS.has(file.format) || IMAGE_EXTENSIONS.has(ext)) return 'image';
    if (VIDEO_FORMATS.has(file.format) || VIDEO_EXTENSIONS.has(ext)) return 'video';
    return 'file';
}

function extensionOf(name: string): string {
    const dot = name.lastIndexOf('.');
    return dot > 0 && dot > name.length - 7 ? name.slice(dot + 1).toUpperCase() : '';
}

export const FileItem = memo(function FileItem({
    file, index, onNavigate, onDownload, loadThumbnail, thumbnailUrl, viewMode, isSelected, onSelect,
    onShowDetails, onContextMenu, onFileDragStart, onDragOver, onDragLeave, onDrop, isDragOver
}: FileItemProps) {
    const elRef = useRef<HTMLButtonElement>(null);
    const kind = getFileKind(file);
    const isFolder = kind === 'folder';
    const isGrid = viewMode === 'grid';
    const hasThumb = Boolean(thumbnailUrl) && (kind === 'image' || kind === 'video');

    // Request the thumbnail only once the item scrolls into view.
    useEffect(() => {
        const el = elRef.current;
        if (!el || (kind !== 'image' && kind !== 'video')) return;

        const observer = new IntersectionObserver((entries) => {
            if (entries[0].isIntersecting) {
                loadThumbnail(file);
                observer.disconnect();
            }
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, [file, kind, loadThumbnail]);

    const handleClick = (e: React.MouseEvent) => {
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
            onSelect(file.handle, index, e);
        } else if (isFolder) {
            onNavigate(file);
        } else {
            onShowDetails(file);
        }
    };

    const handleContextMenu = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu(e, file);
    };

    const handleDownload = (e: React.MouseEvent) => {
        e.stopPropagation();
        onDownload(file);
    };

    const glyphSize = isGrid ? 'size-9' : 'size-[1.1rem]';
    const glyph = isFolder ? (
        <Folder className={clsx(glyphSize, 'fill-disk/25 text-disk-bright')} strokeWidth={1.25} />
    ) : hasThumb ? (
        // Thumbnails are blob URLs read from the device, so next/image does not apply.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumbnailUrl} alt="" className="size-full object-cover" draggable={false} />
    ) : kind === 'image' ? (
        <ImageIcon className={clsx(glyphSize, 'text-approach-faint')} strokeWidth={1.25} />
    ) : kind === 'video' ? (
        <Film className={clsx(glyphSize, 'text-approach-faint')} strokeWidth={1.25} />
    ) : (
        <FileIcon className={clsx(glyphSize, 'text-approach-faint')} strokeWidth={1.25} />
    );

    const selectedMark = isSelected && (
        <span className="absolute left-2 top-2 z-10 grid size-5 place-items-center rounded-full bg-ring text-void">
            <Check className="size-3" strokeWidth={3} />
        </span>
    );

    const dropRing = isDragOver && 'outline outline-1 outline-dashed outline-ring outline-offset-2';

    if (isGrid) {
        const ext = extensionOf(file.filename);
        return (
            <button
                ref={elRef}
                data-handle={file.handle}
                onClick={handleClick}
                onContextMenu={handleContextMenu}
                draggable
                onDragStart={onFileDragStart}
                onDragOver={onDragOver}
                onDragLeave={onDragLeave}
                onDrop={onDrop}
                className={clsx('group flex min-w-0 flex-col gap-2.5 rounded-xl p-1.5 text-left', dropRing)}
            >
                <span
                    className={clsx(
                        'relative grid aspect-square w-full place-items-center overflow-hidden rounded-[10px] border transition-[border-color,background-color,box-shadow] duration-200',
                        isSelected
                            ? 'border-ring bg-ring/[0.07] shadow-[0_0_0_1px_var(--color-ring)]'
                            : 'border-horizon/80 bg-void-raised group-hover:border-approach-faint/60',
                    )}
                >
                    {selectedMark}
                    {glyph}
                    {!isFolder && !hasThumb && ext && (
                        <span className="absolute bottom-2 left-2.5 font-mono text-[0.6rem] tracking-wider text-approach-faint">{ext}</span>
                    )}
                    {kind === 'video' && hasThumb && (
                        <Film className="absolute bottom-2 left-2 size-3.5 text-approach drop-shadow" strokeWidth={2} />
                    )}
                    {!isFolder && (
                        <span
                            role="button"
                            aria-label={`Download ${file.filename}`}
                            title="Download to Mac"
                            onClick={handleDownload}
                            className="absolute right-2 top-2 grid size-7 place-items-center rounded-full bg-void/80 text-approach opacity-0 backdrop-blur-sm transition-opacity hover:text-disk-bright group-hover:opacity-100 group-focus-visible:opacity-100"
                        >
                            <Download className="size-3.5" />
                        </span>
                    )}
                </span>
                <span className="min-w-0 px-0.5">
                    <span className="block truncate text-[0.8125rem] text-approach" title={file.filename}>{file.filename}</span>
                    <span className="mt-0.5 block font-mono text-[0.6875rem] text-approach-faint">
                        {isFolder ? 'Folder' : formatBytes(file.compressedSize)}
                    </span>
                </span>
            </button>
        );
    }

    return (
        <button
            ref={elRef}
            data-handle={file.handle}
            onClick={handleClick}
            onContextMenu={handleContextMenu}
            draggable
            onDragStart={onFileDragStart}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
            className={clsx(
                'group grid w-full grid-cols-[2.25rem_minmax(0,1fr)_6rem_7.5rem_2rem] items-center gap-4 rounded-lg px-3 py-1.5 text-left transition-colors max-md:grid-cols-[2.25rem_minmax(0,1fr)_5rem_2rem]',
                isSelected ? 'bg-ring/[0.09] shadow-[inset_0_0_0_1px_var(--color-ring)]' : 'hover:bg-void-raised',
                dropRing,
            )}
        >
            <span className="relative grid size-9 place-items-center overflow-hidden rounded-md border border-horizon/80 bg-void-raised">
                {glyph}
                {isSelected && (
                    <span className="absolute inset-0 grid place-items-center bg-ring/90 text-void">
                        <Check className="size-3.5" strokeWidth={3} />
                    </span>
                )}
            </span>
            <span className="truncate text-sm text-approach" title={file.filename}>{file.filename}</span>
            <span className="text-right font-mono text-xs text-approach-faint">{isFolder ? '—' : formatBytes(file.compressedSize)}</span>
            <span className="font-mono text-xs text-approach-faint max-md:hidden">{formatMtpDateShort(file.dateModified)}</span>
            {!isFolder ? (
                <span
                    role="button"
                    aria-label={`Download ${file.filename}`}
                    title="Download to Mac"
                    onClick={handleDownload}
                    className="grid size-8 place-items-center rounded-full text-approach-faint opacity-0 transition-opacity hover:bg-horizon hover:text-disk-bright group-hover:opacity-100"
                >
                    <Download className="size-4" />
                </span>
            ) : <span />}
        </button>
    );
});

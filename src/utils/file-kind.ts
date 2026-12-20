import { MtpObjectFormat } from '@/lib/mtp/constants';
import type { MtpObjectInfo } from '@/lib/mtp/mtp-device';

/** What a file is, judged by its MTP format code and, failing that, its extension. */
export type FileKind = 'folder' | 'image' | 'video' | 'audio' | 'document' | 'other';

/** The type filter offered above the file list. */
export type TypeFilter = 'all' | FileKind;

export const TYPE_FILTERS: { value: TypeFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'folder', label: 'Folders' },
    { value: 'image', label: 'Photos' },
    { value: 'video', label: 'Videos' },
    { value: 'audio', label: 'Audio' },
    { value: 'document', label: 'Documents' },
    { value: 'other', label: 'Other' },
];

const IMAGE_FORMATS = new Set<number>([MtpObjectFormat.EXIF_JPEG, MtpObjectFormat.PNG, MtpObjectFormat.BMP, MtpObjectFormat.GIF]);
const VIDEO_FORMATS = new Set<number>([MtpObjectFormat.MPEG, MtpObjectFormat.AVI, MtpObjectFormat.WMV, MtpObjectFormat.MP4]);

const EXTENSION_KINDS: Record<string, FileKind> = {};
const register = (kind: FileKind, extensions: string) => {
    for (const ext of extensions.split(' ')) EXTENSION_KINDS[ext] = kind;
};
register('image', 'jpg jpeg png gif bmp webp heic heif dng raw tif tiff svg avif');
register('video', 'mp4 m4v mov mkv avi wmv flv webm 3gp 3g2 ts mts');
register('audio', 'mp3 m4a aac wav flac ogg oga opus amr wma mid midi');
register('document', 'pdf doc docx xls xlsx ppt pptx odt ods odp txt rtf md csv json xml html htm epub pages numbers key vcf ics');

export function extensionOf(name: string): string {
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function getFileKind(file: Pick<MtpObjectInfo, 'format' | 'filename'>): FileKind {
    if (file.format === MtpObjectFormat.Association) return 'folder';
    if (IMAGE_FORMATS.has(file.format)) return 'image';
    if (VIDEO_FORMATS.has(file.format)) return 'video';
    return EXTENSION_KINDS[extensionOf(file.filename)] ?? 'other';
}

/** Types a browser tab can show by itself, so "Open" previews them instead of downloading again. */
const PREVIEWABLE_EXTENSIONS = new Set([
    'jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg', 'avif',
    'mp4', 'm4v', 'webm', 'mov',
    'mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'oga', 'opus',
    'pdf', 'txt', 'md', 'csv', 'json',
]);

const MIME_TYPES: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp',
    svg: 'image/svg+xml', avif: 'image/avif',
    mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg',
    oga: 'audio/ogg', opus: 'audio/ogg',
    pdf: 'application/pdf', txt: 'text/plain', md: 'text/plain', csv: 'text/plain', json: 'application/json',
};

export function isPreviewable(filename: string): boolean {
    return PREVIEWABLE_EXTENSIONS.has(extensionOf(filename));
}

export function mimeTypeOf(filename: string): string {
    return MIME_TYPES[extensionOf(filename)] ?? 'application/octet-stream';
}

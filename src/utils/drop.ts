export interface UploadEntry {
    file: File;
    /** Path relative to the upload destination, e.g. "Photos/2026/a.jpg". */
    relativePath: string;
}

export function entriesFromFileList(files: FileList | File[]): UploadEntry[] {
    return Array.from(files, file => ({ file, relativePath: file.webkitRelativePath || file.name }));
}

function readFile(entry: FileSystemFileEntry): Promise<File> {
    return new Promise((resolve, reject) => entry.file(resolve, reject));
}

async function readDirectory(entry: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
    const reader = entry.createReader();
    const all: FileSystemEntry[] = [];
    // readEntries returns results in batches; an empty batch marks the end.
    for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
        if (batch.length === 0) return all;
        all.push(...batch);
    }
}

async function walk(entry: FileSystemEntry, out: UploadEntry[]): Promise<void> {
    if (entry.isFile) {
        const file = await readFile(entry as FileSystemFileEntry);
        out.push({ file, relativePath: entry.fullPath.replace(/^\//, '') || file.name });
    } else if (entry.isDirectory) {
        for (const child of await readDirectory(entry as FileSystemDirectoryEntry)) {
            await walk(child, out);
        }
    }
}

/**
 * Collects every file of a drop, descending into dropped folders.
 * Must be called synchronously from the drop handler: the DataTransfer is emptied afterwards.
 */
export async function entriesFromDrop(dataTransfer: DataTransfer): Promise<UploadEntry[]> {
    const fallback = entriesFromFileList(dataTransfer.files);
    const roots = Array.from(dataTransfer.items)
        .filter(item => item.kind === 'file')
        .map(item => item.webkitGetAsEntry?.() ?? null)
        .filter((entry): entry is FileSystemEntry => entry !== null);
    if (roots.length === 0) return fallback;

    const out: UploadEntry[] = [];
    for (const root of roots) {
        await walk(root, out);
    }
    return out;
}

// File System Access API pickers, available in Chromium browsers but not yet in lib.dom.

interface SaveFilePickerOptions {
    suggestedName?: string;
}

interface DirectoryPickerOptions {
    mode?: 'read' | 'readwrite';
}

interface FileSystemFileHandle {
    /** Deletes the file itself. Chromium only. */
    remove?: () => Promise<void>;
}

interface Window {
    showSaveFilePicker?: (options?: SaveFilePickerOptions) => Promise<FileSystemFileHandle>;
    showDirectoryPicker?: (options?: DirectoryPickerOptions) => Promise<FileSystemDirectoryHandle>;
}

// File System Access API pickers, available in Chromium browsers but not yet in lib.dom.

type WellKnownDirectory = 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';

interface SaveFilePickerOptions {
    suggestedName?: string;
    /** Pickers sharing an id reopen in the folder last used with that id. */
    id?: string;
    startIn?: WellKnownDirectory | FileSystemHandle;
}

interface DirectoryPickerOptions {
    mode?: 'read' | 'readwrite';
    id?: string;
    startIn?: WellKnownDirectory | FileSystemHandle;
}

interface FileSystemFileHandle {
    /** Deletes the file itself. Chromium only. */
    remove?: () => Promise<void>;
}

interface Window {
    showSaveFilePicker?: (options?: SaveFilePickerOptions) => Promise<FileSystemFileHandle>;
    showDirectoryPicker?: (options?: DirectoryPickerOptions) => Promise<FileSystemDirectoryHandle>;
}

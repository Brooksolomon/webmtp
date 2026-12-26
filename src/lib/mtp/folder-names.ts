import { mtpDevice } from '@/lib/mtp/mtp-device';

/**
 * Android's shared storage ignores letter case and how accents are encoded, so names that
 * differ only in those ways are the same file there.
 */
export const nameKey = (name: string): string => name.normalize('NFD').toLowerCase();

/**
 * The names in use in phone folders, read once per folder, for one batch of changes.
 *
 * Every operation that puts a name into a folder must claim it here first. Phones refuse a
 * name that matches exactly, but accept one that differs only in case ("A.JPG" and "a.jpg")
 * and then silently overwrite the existing file.
 */
export class FolderNames {
    private readonly folders = new Map<number, Promise<Set<string>>>();

    constructor(private readonly storageId: number) { }

    private read(parentHandle: number): Promise<Set<string>> {
        let names = this.folders.get(parentHandle);
        if (!names) {
            names = mtpDevice.listObjects(this.storageId, parentHandle)
                .then(items => new Set(items.map(item => nameKey(item.filename))));
            // Read again next time instead of remembering a failure.
            names.catch(() => this.folders.delete(parentHandle));
            this.folders.set(parentHandle, names);
        }
        return names;
    }

    /** Runs `action`, which puts `name` into the folder, unless the name is taken. */
    async claim<T>(parentHandle: number, name: string, action: () => Promise<T>): Promise<T> {
        const names = await this.read(parentHandle);
        const key = nameKey(name);
        if (names.has(key)) throw new Error(`"${name}" already exists in that folder`);
        const result = await action();
        names.add(key);
        return result;
    }
}

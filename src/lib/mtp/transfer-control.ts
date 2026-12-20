/** What a long-running transfer needs in order to be paused or cancelled. */
export interface TransferControl {
    readonly signal: AbortSignal;
    /** Resolves once the transfer may continue; rejects with an AbortError if it was cancelled. */
    waitIfPaused(): Promise<void>;
}

export function abortError(message = 'Transfer cancelled'): DOMException {
    return new DOMException(message, 'AbortError');
}

export function isAbortError(err: unknown): boolean {
    return typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'AbortError';
}

export function throwIfAborted(control?: TransferControl): void {
    if (control?.signal.aborted) throw abortError();
}

export function errorMessage(err: unknown): string {
    if (err instanceof Error && err.message) return err.message;
    return typeof err === 'string' && err ? err : 'Unknown error';
}

export class TransferController implements TransferControl {
    private readonly abortController = new AbortController();
    private waiters: Array<() => void> = [];
    private isPaused = false;
    /** performance.now() of the last resume, so callers can restart speed measurement. */
    resumedAt = 0;

    get signal(): AbortSignal {
        return this.abortController.signal;
    }

    get paused(): boolean {
        return this.isPaused;
    }

    pause(): void {
        this.isPaused = true;
    }

    resume(): void {
        this.isPaused = false;
        this.resumedAt = performance.now();
        this.wake();
    }

    cancel(): void {
        this.abortController.abort();
        // A paused transfer must wake up to notice it was cancelled.
        this.wake();
    }

    waitIfPaused = async (): Promise<void> => {
        while (this.isPaused && !this.signal.aborted) {
            await new Promise<void>(resolve => this.waiters.push(resolve));
        }
        if (this.signal.aborted) throw abortError();
    };

    private wake(): void {
        const waiters = this.waiters;
        this.waiters = [];
        waiters.forEach(resolve => resolve());
    }
}

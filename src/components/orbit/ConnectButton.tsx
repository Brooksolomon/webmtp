'use client';

import { useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { Loader2 } from 'lucide-react';
import { UsbManager, usbManager } from '@/lib/usb/usb-manager';
import { errorMessage } from '@/lib/mtp/transfer-control';

const subscribeNever = () => () => { };

/** True in browsers that expose WebUSB (Chrome, Edge, Opera on desktop). */
export function useWebUsbSupport(): boolean | null {
  return useSyncExternalStore(subscribeNever, () => UsbManager.isSupported, () => null);
}

interface ConnectButtonProps {
  size?: 'lg' | 'md';
  onEnergy?: (energy: number) => void;
  className?: string;
}

/**
 * Opens the browser's USB device picker right here, then carries the open connection
 * into the file browser. The USB manager is a module singleton, so the device stays
 * claimed across the client-side navigation and /app picks it up without asking again.
 */
export function ConnectButton({ size = 'lg', onEnergy, className }: ConnectButtonProps) {
  const router = useRouter();
  const supported = useWebUsbSupport();
  const [state, setState] = useState<'idle' | 'connecting'>('idle');
  const [error, setError] = useState<string | null>(null);

  const connect = async () => {
    if (!supported) {
      router.push('/app');
      return;
    }
    setError(null);
    setState('connecting');
    onEnergy?.(1);
    try {
      if (!usbManager.isConnected) await usbManager.requestDevice();
      router.push('/app');
    } catch (err) {
      const dismissed = (err as { name?: string }).name === 'NotFoundError';
      if (!dismissed) setError(errorMessage(err));
      setState('idle');
      onEnergy?.(0);
    }
  };

  return (
    <div className={clsx('flex flex-col gap-3', className)}>
      <button
        type="button"
        onClick={connect}
        disabled={state === 'connecting'}
        data-live={state === 'connecting'}
        onPointerEnter={() => onEnergy?.(1)}
        onPointerLeave={() => state === 'idle' && onEnergy?.(0)}
        onFocus={() => onEnergy?.(1)}
        onBlur={() => state === 'idle' && onEnergy?.(0)}
        className={clsx(
          'pill-orbit',
          size === 'lg' ? 'h-16 pl-9 pr-3 text-sm' : 'h-12 pl-7 pr-2.5 text-xs',
        )}
      >
        <span>{state === 'connecting' ? 'Waiting for phone' : 'Connect phone'}</span>
        <span
          className={clsx(
            'grid place-items-center rounded-full border border-ring/70 text-ring',
            size === 'lg' ? 'size-10' : 'size-8',
          )}
          aria-hidden="true"
        >
          {state === 'connecting'
            ? <Loader2 className="size-4 animate-spin" />
            : <span className="ring-dot !size-3.5" />}
        </span>
      </button>
      {error && (
        <p role="alert" className="max-w-sm text-sm text-recession-soft">
          {error}
        </p>
      )}
    </div>
  );
}

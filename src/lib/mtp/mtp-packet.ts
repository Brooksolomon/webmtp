import type { Bytes } from '../usb/usb-manager';
import { MtpContainerType } from './constants';

export const MTP_HEADER_SIZE = 12;

export interface MtpContainer {
    length: number;
    type: MtpContainerType;
    code: number;
    transactionId: number;
    payload: Bytes;
}

/** Writes the 12-byte container header (little endian) at the start of `target`. */
export function writeContainerHeader(target: Bytes, length: number, type: MtpContainerType, code: number, transactionId: number): void {
    const view = new DataView(target.buffer, target.byteOffset, MTP_HEADER_SIZE);
    view.setUint32(0, length, true);
    view.setUint16(4, type, true);
    view.setUint16(6, code, true);
    view.setUint32(8, transactionId, true);
}

export function buildCommand(opCode: number, transactionId: number, params: number[] = []): Bytes {
    const buffer = new Uint8Array(MTP_HEADER_SIZE + params.length * 4);
    writeContainerHeader(buffer, buffer.byteLength, MtpContainerType.Command, opCode, transactionId);
    const view = new DataView(buffer.buffer);
    params.forEach((param, index) => {
        view.setUint32(MTP_HEADER_SIZE + index * 4, param >>> 0, true);
    });
    return buffer;
}

/** Builds a complete data container: header followed by `data`. */
export function buildDataContainer(opCode: number, transactionId: number, data: Bytes): Bytes {
    const buffer = new Uint8Array(MTP_HEADER_SIZE + data.byteLength);
    writeContainerHeader(buffer, buffer.byteLength, MtpContainerType.Data, opCode, transactionId);
    buffer.set(data, MTP_HEADER_SIZE);
    return buffer;
}

/** Encodes a string as an MTP string: char count (including the terminator), then UTF-16LE. */
export function encodeMtpString(str: string): Bytes {
    if (!str) return new Uint8Array([0]);
    if (str.length > 254) throw new Error('Name is too long (maximum 254 characters)');
    const numChars = str.length + 1;
    const buf = new Uint8Array(1 + numChars * 2);
    buf[0] = numChars;
    for (let i = 0; i < str.length; i++) {
        const code = str.charCodeAt(i);
        buf[1 + i * 2] = code & 0xFF;
        buf[2 + i * 2] = code >> 8;
    }
    return buf;
}

/** Formats a date as an MTP DateTime string (YYYYMMDDThhmmss, device-local time). */
export function toMtpDateTime(date: Date): string {
    const pad = (n: number, width = 2) => String(n).padStart(width, '0');
    return `${pad(date.getFullYear(), 4)}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
        + `T${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/** Sequential little-endian reader over an MTP dataset. */
export class MtpReader {
    private readonly view: DataView;
    private offset = 0;

    constructor(data: Bytes) {
        this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    }

    u8(): number {
        const value = this.view.getUint8(this.offset);
        this.offset += 1;
        return value;
    }

    u16(): number {
        const value = this.view.getUint16(this.offset, true);
        this.offset += 2;
        return value;
    }

    u32(): number {
        const value = this.view.getUint32(this.offset, true);
        this.offset += 4;
        return value;
    }

    /** Reads a 64-bit value as a number; exact up to 2^53, far beyond any real file size. */
    u64(): number {
        const low = this.u32();
        const high = this.u32();
        return high * 2 ** 32 + low;
    }

    string(): string {
        const numChars = this.u8();
        let str = '';
        for (let i = 0; i < numChars; i++) {
            const code = this.u16();
            if (code !== 0) str += String.fromCharCode(code);
        }
        return str;
    }

    u16Array(): number[] {
        const count = this.u32();
        return Array.from({ length: count }, () => this.u16());
    }

    u32Array(): number[] {
        const count = this.u32();
        return Array.from({ length: count }, () => this.u32());
    }

    /**
     * Reads one value of the given MTP data type code. Numbers up to 64 bits come back as
     * numbers, strings as strings; 128-bit values and arrays are skipped and return null.
     */
    value(dataType: number): number | string | null {
        switch (dataType) {
            case 0x0001: case 0x0002: return this.u8();
            case 0x0003: case 0x0004: return this.u16();
            case 0x0005: case 0x0006: return this.u32();
            case 0x0007: case 0x0008: return this.u64();
            case 0x0009: case 0x000A: this.offset += 16; return null;
            case 0xFFFF: return this.string();
        }
        if (dataType >= 0x4001 && dataType <= 0x400A) {
            const elementSize = [1, 1, 2, 2, 4, 4, 8, 8, 16, 16][dataType - 0x4001];
            this.offset += this.u32() * elementSize;
            return null;
        }
        throw new Error(`Unknown MTP data type 0x${dataType.toString(16)}`);
    }
}

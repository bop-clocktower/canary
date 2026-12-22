/**
 * Reads named entries out of a zip in memory. Just enough for a Playwright
 * `trace.zip`: stored and deflated entries found through the central
 * directory. No zip64 or encryption, and every inflate is capped so a hostile
 * archive cannot exhaust memory.
 */

import { inflateRawSync } from 'node:zlib';

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const EOCD_SIZE = 22;
const MAX_COMMENT = 0xffff;
const ENCRYPTED = 1;
const STORED = 0;
const DEFLATED = 8;

/** Largest total uncompressed size read from one archive. */
export const MAX_INFLATED = 256 * 1024 * 1024;

function findEocd(zip: Buffer): number {
  const floor = Math.max(0, zip.length - EOCD_SIZE - MAX_COMMENT);
  for (let at = zip.length - EOCD_SIZE; at >= floor; at--)
    if (zip.readUInt32LE(at) === EOCD) return at;
  throw new Error('not a zip archive');
}

function entryData(zip: Buffer, header: number, budget: number): Buffer {
  const method = zip.readUInt16LE(header + 10);
  const local = zip.readUInt32LE(header + 42);
  if (zip.readUInt16LE(header + 8) & ENCRYPTED)
    throw new Error('encrypted zip entry');
  if (zip.readUInt32LE(local) !== LOCAL) throw new Error('corrupt zip entry');
  const start =
    local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const raw = zip.subarray(start, start + zip.readUInt32LE(header + 20));
  if (method === STORED) return raw;
  if (method !== DEFLATED) throw new Error('unsupported zip compression');
  return inflateRawSync(raw, { maxOutputLength: Math.max(1, budget) });
}

/** Text of every entry whose name passes `wanted`, in archive order. */
export function readZipEntries(
  zip: Buffer,
  wanted: (name: string) => boolean,
): string[] {
  const eocd = findEocd(zip);
  const count = zip.readUInt16LE(eocd + 10);
  const texts: string[] = [];
  let budget = MAX_INFLATED;
  let at = zip.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(at) !== CENTRAL)
      throw new Error('corrupt zip directory');
    const nameEnd = at + 46 + zip.readUInt16LE(at + 28);
    if (wanted(zip.toString('utf8', at + 46, nameEnd))) {
      const data = entryData(zip, at, budget);
      budget -= data.length;
      if (budget < 0) throw new Error('zip contents too large');
      texts.push(data.toString('utf8'));
    }
    at = nameEnd + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return texts;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const utf8encode = (text: string): Uint8Array => encoder.encode(text);
export const utf8decode = (bytes: Uint8Array): string => decoder.decode(bytes);

export function b64encode(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function b64decode(text: string): Uint8Array {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

/** Copie dans un ArrayBuffer neuf (accepté partout comme BlobPart). */
export const toBlob = (bytes: Uint8Array, type = 'application/octet-stream'): Blob =>
  new Blob([new Uint8Array(bytes)], { type });

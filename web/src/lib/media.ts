import { toBlob } from './bytes';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_SIDE = 1600;

/**
 * Ouvre le sélecteur de fichiers du navigateur. À appeler directement dans un clic
 * (les navigateurs refusent sinon). Renvoie null si l'utilisateur annule.
 */
export function pickFile(opts: { accept?: string; capture?: 'environment' | 'user' } = {}): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (opts.accept) input.accept = opts.accept;
    if (opts.capture) input.setAttribute('capture', opts.capture);
    input.style.display = 'none';
    let done = false;
    const finish = (f: File | null) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(f);
    };
    input.addEventListener('change', () => finish(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}

/**
 * Ré-encode l'image en JPEG sans aucune métadonnée (GPS, appareil, date) :
 * le canvas ne garde que les pixels. L'orientation EXIF est appliquée et l'image
 * réduite à 1600 px maximum.
 */
export async function scrubImage(file: Blob): Promise<Uint8Array> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Image illisible');
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image illisible');
  ctx.fillStyle = '#ffffff'; // le JPEG n'a pas de transparence
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.82));
  if (!blob) throw new Error('Image illisible');
  return new Uint8Array(await blob.arrayBuffer());
}

export interface PickedFile {
  bytes: Uint8Array;
  name: string;
}

/**
 * Lit un fichier choisi. Le nom d'origine est remplacé par un nom neutre
 * sauf si [keepName] est vrai (un nom de fichier peut trahir son auteur).
 */
export async function readPickedFile(file: File, keepName: boolean): Promise<PickedFile> {
  if (file.size > MAX_FILE_BYTES) throw new Error('Fichier trop gros (10 Mo maximum)');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const dot = file.name.lastIndexOf('.');
  const ext = dot > 0 ? file.name.slice(dot) : '';
  const neutral = `fichier_${Date.now() % 100000}${ext}`;
  return { bytes, name: keepName ? file.name : neutral };
}

/** Enregistre des octets déchiffrés sur l'appareil (téléchargement du navigateur). */
export function saveBytes(data: Uint8Array, name: string): void {
  const safe = name.replace(/[^\w.-]/g, '_') || 'fichier';
  const url = URL.createObjectURL(toBlob(data));
  const a = document.createElement('a');
  a.href = url;
  a.download = safe;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

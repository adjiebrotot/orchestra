import { isText, readBackdrop } from '@pawchestra/render/backdrop-settings.ts';
import type { BackdropSettings, Json } from '@pawchestra/render/backdrop-settings.ts';
import { clearBakedBackground } from './image-matte.ts';

/**
 * The browser storage of the stage dressing (design 4.5, backdrop): the settings in the local
 * storage, and the images of the user in IndexedDB, because an image is too large for the local
 * storage. No image leaves the browser (design 2.7).
 */

/** The key of the settings in the local storage. */
const SETTINGS_KEY = 'orchestra-backdrop';

/** The database and the store of the images. */
const DATABASE = { name: 'orchestra-backdrop', version: 1, store: 'images' } as const;

/** The longest side of a stored image, in pixels. A banner or a screen needs no more. */
export const IMAGE_MAX_SIDE = 1600;

/**
 * The largest video file that the store keeps, in bytes. The browser can keep less: a video then
 * stays for the visit.
 */
export const VIDEO_MAX_BYTES = 300 * 1024 * 1024;

/** One image or video of the user, as the database keeps it. */
export interface StoredImage {
  /** The id: `img:<uuid>` for an image, or `vid:<uuid>` for a video. */
  readonly id: string;
  /** The file name, for the list of the panel. */
  readonly name: string;
  /** The image as a PNG file, or the video file as the user gave it. */
  readonly blob: Blob;
}

/**
 * Tells if a value of the database is a stored image.
 *
 * @param value The value.
 * @returns True for an image.
 */
function isStoredImage(value: unknown): value is StoredImage {
  return (
    value instanceof Object &&
    'id' in value &&
    'name' in value &&
    'blob' in value &&
    isText(value.id) &&
    isText(value.name) &&
    value.blob instanceof Blob
  );
}

/**
 * Reads the settings of the dressing, or gives the defaults.
 *
 * @returns The settings.
 */
export function loadBackdropSettings(): BackdropSettings {
  try {
    const text = window.localStorage.getItem(SETTINGS_KEY);
    const data: Json = text ? JSON.parse(text) : null;
    return readBackdrop(data);
  } catch {
    // The browser keeps no data, for example in a private window, or the data is broken.
    return readBackdrop(null);
  }
}

/**
 * Saves the settings of the dressing.
 *
 * @param settings The settings.
 */
export function saveBackdropSettings(settings: BackdropSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // The browser keeps no data, for example in a private window.
  }
}

/**
 * Opens the database of the images.
 *
 * @returns The database.
 */
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DATABASE.name, DATABASE.version);
    request.addEventListener('upgradeneeded', () => {
      request.result.createObjectStore(DATABASE.store, { keyPath: 'id' });
    });
    request.addEventListener('success', () => {
      resolve(request.result);
    });
    request.addEventListener('error', () => {
      reject(request.error ?? new Error('The image store did not open.'));
    });
  });
}

/**
 * Runs one request on the store of the images, and closes the database.
 *
 * @param mode The mode of the transaction.
 * @param run Makes the request.
 * @returns The result of the request.
 */
async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(database.transaction(DATABASE.store, mode).objectStore(DATABASE.store));
      request.addEventListener('success', () => {
        resolve(request.result);
      });
      request.addEventListener('error', () => {
        reject(request.error ?? new Error('The image store failed.'));
      });
    });
  } finally {
    database.close();
  }
}

/**
 * Reads all the images of the user.
 *
 * @returns The images, or none when the browser keeps no data.
 */
export async function loadImages(): Promise<StoredImage[]> {
  try {
    const all = await withStore('readonly', (store) => store.getAll());
    return all.filter(isStoredImage);
  } catch {
    return [];
  }
}

/**
 * Saves an image of the user.
 *
 * @param image The image.
 */
export async function saveImage(image: StoredImage): Promise<void> {
  await withStore('readwrite', (store) => store.put(image));
}

/**
 * Deletes an image of the user.
 *
 * @param id The image id.
 */
export async function deleteImage(id: string): Promise<void> {
  await withStore('readwrite', (store) => store.delete(id));
}

/**
 * Draws an image file on a canvas, at most {@link IMAGE_MAX_SIDE} on its longest side. A baked
 * light background along the border becomes transparent (`clearBakedBackground()`).
 *
 * @param blob The image file.
 * @returns The canvas.
 */
export async function decodeImage(blob: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  if (context) {
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    if (clearBakedBackground(pixels.data, canvas.width, canvas.height)) {
      context.putImageData(pixels, 0, 0);
    }
  }
  return canvas;
}

/**
 * Makes the PNG file of a canvas.
 *
 * @param canvas The canvas.
 * @returns The file.
 */
export function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('The image could not be saved.'));
      }
    }, 'image/png');
  });
}

/** A video of the user, ready to play on the screen. */
export interface DecodedVideo {
  /** The video element: muted, in a loop, and not in the page. */
  readonly video: HTMLVideoElement;
  /** One frame of the video, for the picture of the panel. */
  readonly poster: HTMLCanvasElement;
}

/**
 * Opens a video file for the screen (design 4.5, backdrop). The video plays with no sound, because
 * the music comes from the score.
 *
 * @param blob The video file.
 * @returns The video and one frame of it.
 * @throws Error if the browser cannot play the file.
 */
export async function decodeVideo(blob: Blob): Promise<DecodedVideo> {
  const video = document.createElement('video');
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = URL.createObjectURL(blob);
  await new Promise<void>((resolve, reject) => {
    video.addEventListener(
      'loadeddata',
      () => {
        resolve();
      },
      { once: true },
    );
    video.addEventListener(
      'error',
      () => {
        reject(new Error('The video could not be read.'));
      },
      { once: true },
    );
  });
  // The first frame is often black: a frame a short time in shows the video better.
  const at = Number.isFinite(video.duration) ? Math.min(0.5, video.duration / 2) : 0;
  if (at > 0) {
    await new Promise<void>((resolve) => {
      video.addEventListener(
        'seeked',
        () => {
          resolve();
        },
        { once: true },
      );
      video.currentTime = at;
    });
  }
  const scale = Math.min(1, 320 / Math.max(1, video.videoWidth, video.videoHeight));
  const poster = document.createElement('canvas');
  poster.width = Math.max(1, Math.round(video.videoWidth * scale));
  poster.height = Math.max(1, Math.round(video.videoHeight * scale));
  poster.getContext('2d')?.drawImage(video, 0, 0, poster.width, poster.height);
  return { video, poster };
}

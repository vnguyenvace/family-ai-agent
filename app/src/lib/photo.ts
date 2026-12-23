import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { ActionSheetIOS } from 'react-native';

import type { ChatDocument, ChatImage } from './chat';

const MAX_WIDTH = 1600; // plenty for reading a printed notice; keeps uploads around 300–600 KB

const MAX_FILE_BYTES = 5 * 1024 * 1024; // the server checks this too, with a 20-page limit

/** What is attached to the next message: a photo (shrunk to a JPEG) or a PDF file. */
export type PickedPhoto =
  | { kind: 'photo'; uri: string; image: ChatImage }
  | { kind: 'file'; name: string; document: ChatDocument };

/** Ask "Take Photo / Choose from Library / Choose File", then prepare it for the agent. */
export function pickPhoto(): Promise<PickedPhoto | null> {
  return new Promise((resolve, reject) => {
    ActionSheetIOS.showActionSheetWithOptions(
      { options: ['Take Photo', 'Choose from Library', 'Choose File (PDF)', 'Cancel'], cancelButtonIndex: 3 },
      async (index) => {
        try {
          if (index === 3) return resolve(null);
          resolve(await pickFrom(index === 0 ? 'camera' : index === 1 ? 'library' : 'file'));
        } catch (e) {
          reject(e);
        }
      },
    );
  });
}

/** One source straight away: the camera, the photo library, or a PDF from Files. */
export async function pickFrom(source: 'camera' | 'library' | 'file'): Promise<PickedPhoto | null> {
  if (source === 'file') return pickPdf();
  let result: ImagePicker.ImagePickerResult;
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Allow Camera for nBOT in Settings to take a photo.');
    result = await ImagePicker.launchCameraAsync({ mediaTypes: 'images', quality: 1 });
  } else {
    result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', quality: 1 });
  }
  if (result.canceled || !result.assets[0]) return null;
  return shrink(result.assets[0]);
}

const shrink = (asset: ImagePicker.ImagePickerAsset) => photoFromUri(asset.uri, asset.width);

/** A photo at `uri` (e.g. shared from another app), shrunk to a JPEG for the agent. */
export async function photoFromUri(uri: string, width: number): Promise<PickedPhoto> {
  const context = ImageManipulator.manipulate(uri);
  if (!width || width > MAX_WIDTH) context.resize({ width: MAX_WIDTH });
  const ref = await context.renderAsync();
  const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
  if (!saved.base64) throw new Error('Could not read that photo.');
  return { kind: 'photo', uri: saved.uri, image: { media_type: 'image/jpeg', data: saved.base64 } };
}

/** A PDF from Files, iCloud Drive or Downloads. The picker hands back a temporary copy. */
async function pickPdf(): Promise<PickedPhoto | null> {
  const picked = await File.pickFileAsync({ mimeTypes: 'application/pdf' });
  if (picked.canceled) return null;
  return readPdf(picked.result, picked.result.name);
}

/** A PDF at `uri` (e.g. shared from Mail or Files). */
export const pdfFromUri = (uri: string, name: string) => readPdf(new File(uri), name);

async function readPdf(file: File, name: string): Promise<PickedPhoto> {
  if (file.size > MAX_FILE_BYTES) throw new Error('That file is too large. Files up to 5 MB work.');
  const data = await file.base64();
  return { kind: 'file', name, document: { media_type: 'application/pdf', data, name } };
}

// Handing an attachment picked on Today over to Chat (too large for a route parameter).
let handedOver: PickedPhoto | null = null;
export const handOverAttachment = (picked: PickedPhoto) => {
  handedOver = picked;
};
export function takeHandedOverAttachment(): PickedPhoto | null {
  const picked = handedOver;
  handedOver = null;
  return picked;
}

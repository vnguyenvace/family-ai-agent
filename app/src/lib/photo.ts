import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { ActionSheetIOS } from 'react-native';

import type { ChatImage } from './chat';

const MAX_WIDTH = 1600; // plenty for reading a printed notice; keeps uploads around 300–600 KB

export type PickedPhoto = { uri: string; image: ChatImage };

/** Ask "Take Photo / Choose from Library", then shrink the photo to a JPEG for the agent. */
export function pickPhoto(): Promise<PickedPhoto | null> {
  return new Promise((resolve, reject) => {
    ActionSheetIOS.showActionSheetWithOptions(
      { options: ['Take Photo', 'Choose from Library', 'Cancel'], cancelButtonIndex: 2 },
      async (index) => {
        try {
          if (index === 2) return resolve(null);
          let result: ImagePicker.ImagePickerResult;
          if (index === 0) {
            const perm = await ImagePicker.requestCameraPermissionsAsync();
            if (!perm.granted) throw new Error('Allow Camera for Family Agent in Settings to take a photo.');
            result = await ImagePicker.launchCameraAsync({ mediaTypes: 'images', quality: 1 });
          } else {
            result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', quality: 1 });
          }
          if (result.canceled || !result.assets[0]) return resolve(null);
          resolve(await shrink(result.assets[0]));
        } catch (e) {
          reject(e);
        }
      },
    );
  });
}

async function shrink(asset: ImagePicker.ImagePickerAsset): Promise<PickedPhoto> {
  const context = ImageManipulator.manipulate(asset.uri);
  if (asset.width > MAX_WIDTH) context.resize({ width: MAX_WIDTH });
  const ref = await context.renderAsync();
  const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
  if (!saved.base64) throw new Error('Could not read that photo.');
  return { uri: saved.uri, image: { media_type: 'image/jpeg', data: saved.base64 } };
}

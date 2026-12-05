import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';

const dir = () => new Directory(Paths.document, 'receipts');

/**
 * Take or choose a photo and keep a copy in the app's documents folder (the picker's own file
 * lives in the cache and can disappear). Returns the copy's URI, or null when cancelled.
 */
export async function pickReceipt(from: 'camera' | 'library'): Promise<string | null> {
  if (from === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Camera access was denied. Allow it in system settings to photograph receipts.');
  }
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: 'images', quality: 0.6 };
  const res = from === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (res.canceled) return null;
  const d = dir();
  d.create({ idempotent: true, intermediates: true });
  const src = new File(res.assets[0].uri);
  const ext = (src.name.split('.').pop() || 'jpg').toLowerCase();
  const dest = new File(d, `receipt-${Date.now()}.${ext}`);
  await src.copy(dest);
  return dest.uri;
}

export function deleteReceipt(uri: string | null | undefined) {
  if (!uri) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch (e) {
    console.warn('could not delete receipt', e);
  }
}

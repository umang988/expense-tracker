import { NativeModule, requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

export type RawSms = { id: string; address: string; body: string; date: number };
export type IncomingSms = { address: string; body: string; date: number };

type SmsReaderEvents = {
  onSmsReceived: (sms: IncomingSms) => void;
};

declare class SmsReaderModuleType extends NativeModule<SmsReaderEvents> {
  hasPermission(): boolean;
  getMessages(sinceMs: number, limit: number): Promise<RawSms[]>;
}

// Optional so the JS bundle still loads on iOS / Expo Go, where SMS access is impossible.
const SmsReader =
  Platform.OS === 'android' ? requireOptionalNativeModule<SmsReaderModuleType>('SmsReader') : null;

export const isSmsSupported = SmsReader != null;
export default SmsReader;

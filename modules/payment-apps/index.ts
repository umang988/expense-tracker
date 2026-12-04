import { NativeModule, requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

export type UpiApp = { packageName: string; label: string };
export type PaymentNotification = { packageName: string; label: string; title: string; text: string; date: number };

type PaymentAppsEvents = {
  onPaymentNotification: (e: { pending: boolean }) => void;
};

declare class PaymentAppsModuleType extends NativeModule<PaymentAppsEvents> {
  getUpiApps(): Promise<UpiApp[]>;
  hasNotificationAccess(): boolean;
  openNotificationAccessSettings(): void;
  /** Queued payment notifications since the last call; the queue is emptied. */
  drainNotifications(): PaymentNotification[];
}

// Optional so the JS bundle still loads on iOS / Expo Go, where none of this exists.
const PaymentApps =
  Platform.OS === 'android' ? requireOptionalNativeModule<PaymentAppsModuleType>('PaymentApps') : null;

export const isPaymentAppsSupported = PaymentApps != null;
export default PaymentApps;

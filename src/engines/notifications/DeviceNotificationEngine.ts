import {NativeModules, PermissionsAndroid, Platform} from 'react-native';
import {BaseEngine} from '@core/base/BaseEngine';

interface NativeNotificationBridge {
  notify(title: string, body: string, category: string): Promise<boolean>;
}

/**
 * Offline native Android device push notification engine.
 * Posts system status-bar notifications for alerts without rendering in-app banners.
 */
export class DeviceNotificationEngine extends BaseEngine {
  private readonly bridge: NativeNotificationBridge | undefined;
  private permissionRequested = false;

  constructor() {
    super('DeviceNotificationEngine');
    this.bridge = NativeModules.ExamIQNotification as
      | NativeNotificationBridge
      | undefined;
  }

  public isNativeAvailable(): boolean {
    return Boolean(this.bridge && typeof this.bridge.notify === 'function');
  }

  public async initialize(): Promise<void> {
    this.initialized = true;
  }

  /**
   * Requests Android 13+ (API 33+) POST_NOTIFICATIONS runtime permission once cleanly.
   */
  public async requestPermission(): Promise<boolean> {
    if (Platform.OS !== 'android') {
      return false;
    }
    const apiLevel =
      typeof Platform.Version === 'number'
        ? Platform.Version
        : parseInt(String(Platform.Version), 10) || 0;
    if (apiLevel < 33) {
      return true;
    }
    if (this.permissionRequested) {
      try {
        return await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
        );
      } catch {
        return false;
      }
    }
    this.permissionRequested = true;
    try {
      const already = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      );
      if (already) {
        return true;
      }
      const status = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      );
      return status === PermissionsAndroid.RESULTS.GRANTED;
    } catch {
      return false;
    }
  }

  public async sendDeviceAlert(
    title: string,
    body?: string,
    category: string = 'exam',
  ): Promise<boolean> {
    if (!this.isNativeAvailable()) {
      return false;
    }
    try {
      await this.requestPermission();
      return await this.bridge!.notify(
        title,
        body?.trim() || 'Open ExamIQ to review details.',
        category,
      );
    } catch {
      return false;
    }
  }
}

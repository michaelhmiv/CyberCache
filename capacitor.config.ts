import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.michaelhmiv.cybercache',
  appName: 'CyberCache',
  webDir: 'dist',
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#08090d',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    LocalNotifications: {
      // Timer reminders (PR-05): the 'cc-timers' channel itself is
      // created at first schedule by src/lib/notifications/
      // localReminders.ts; the plugin manifest already declares
      // POST_NOTIFICATIONS + SCHEDULE_EXACT_ALARM (Android 13+).
      iconColor: '#FF9000',
    },
    SocialLogin: {
      providers: {
        google: true,
        facebook: false,
        apple: true,
        twitter: false,
      },
      logLevel: 1,
    },
  },
};

export default config;

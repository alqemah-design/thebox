// The phone app (iOS and Android) wraps the game's own build (dist/), with every page inside the app:
// no server.url, so the app opens without the internet and talks to https://albox.fun only for the game
// itself (client/src/platform.ts). Steps to build and publish: docs/IOS.md.
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'fun.albox.app',
  appName: 'لعبة الصندوق',
  webDir: 'dist',
  backgroundColor: '#1d1438',
  ios: {
    // The pages already keep clear of the notch and the home bar (env(safe-area-inset-*)).
    contentInset: 'never',
    scheme: 'capacitor',
  },
  android: {
    // Pages at https://localhost (the default), as the Worker's CORS list expects.
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: {
      // Hidden by the app as soon as the first screen is drawn (client/src/native.ts).
      launchAutoHide: false,
      launchShowDuration: 0,
      backgroundColor: '#1d1438',
      showSpinner: false,
      androidScaleType: 'CENTER_CROP',
      splashFullScreen: false,
      splashImmersive: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#1d1438',
      overlaysWebView: false,
    },
  },
};

export default config;

/**
 * Capacitor Mobile Wrapper Configuration (Android / iOS)
 * Wraps the TASQ-ONE Next.js PWA for native app distribution.
 */
const capacitorConfig = {
  appId: "com.tasqone.app",
  appName: "TASQ-ONE",
  webDir: "public",
  server: {
    url: process.env.NEXT_PUBLIC_APP_URL || "https://saas-t1.tasqoneworkos.workers.dev",
    cleartext: false,
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default capacitorConfig;

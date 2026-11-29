import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  type Firestore,
} from "firebase/firestore";
import { getStorage } from "firebase/storage";
import { getAnalytics, isSupported } from "firebase/analytics";
import { initializeAppCheck, ReCaptchaV3Provider, AppCheck } from "firebase/app-check";

// Ghi thẳng cấu hình trong code để không bao giờ lỗi build trên Cloudflare/Vercel
const firebaseConfig = {
  apiKey: "AIzaSyC9aoqv2xUbCmIu-U1SkqAwVzpyr_iFmI8",
  authDomain: "dao-tam.firebaseapp.com",
  projectId: "dao-tam",
  storageBucket: "dao-tam.firebasestorage.app",
  messagingSenderId: "909784804370",
  appId: "1:909784804370:web:e75090ba50b9b4e7687ccb",
  measurementId: "G-GH70V1FYNF",
  firestoreDatabaseId: "(default)",
  oAuthClientId: "121387457310-f30294i8bbhc63trcbfr8t08gcibg58g.apps.googleusercontent.com"
};

export { firebaseConfig };

// 1. Khởi tạo app cho Firestore, Storage & Auth
export const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();

export let analytics: any = null;
if (typeof window !== "undefined") {
  isSupported().then((yes) => {
    if (yes) analytics = getAnalytics(app);
  });
}

// 2. Khởi tạo Firestore (tối ưu mạng di động) & Storage (tránh treo upload ảnh)
let db: Firestore;
try {
  db = initializeFirestore(
    app,
    { experimentalForceLongPolling: true },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

const storage = getStorage(app);
storage.maxUploadRetryTime = 8000;
storage.maxOperationRetryTime = 8000;
const auth = getAuth(app);

export { db, auth, storage };

// 3. App Check an toàn (chỉ bật khi có key thật, không dùng key giả)
export let appCheck: AppCheck | null = null;

export function initFirebaseAppCheck(): AppCheck | null {
  if (typeof window === "undefined") return null;
  if (appCheck) return appCheck;

  try {
    const recaptchaKey = (
      (firebaseConfig as any).recaptchaSiteKey ||
      import.meta.env?.VITE_RECAPTCHA_SITE_KEY ||
      ""
    ).trim();

    if (!recaptchaKey || recaptchaKey.includes("YOUR_RECAPTCHA") || recaptchaKey.includes("XXXX")) {
      return null;
    }

    const isDevEnv =
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1" ||
      window.location.hostname.includes("run.app") ||
      window.location.hostname.includes("vercel.app");

    if (isDevEnv) {
      (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    }

    appCheck = initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(recaptchaKey),
      isTokenAutoRefreshEnabled: true,
    });

    return appCheck;
  } catch (err) {
    console.warn("[AppCheck] Fallback:", err);
    return null;
  }
}

if (typeof window !== "undefined") {
  try {
    initFirebaseAppCheck();
  } catch {}
}

// 4. Đăng nhập Google
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });
export const GOOGLE_OAUTH_CLIENT_ID = firebaseConfig.oAuthClientId;

// 5. Danh sách 2 Quản Trị Viên (Admin) chính thức
export const ADMIN_EMAILS: string[] = [
  "hoaamcac@gmail.com",
  "meoyeutien22@gmail.com",
];

export function checkIsAdmin(email?: string | null): boolean {
  if (!email) return false;
  const clean = email.toLowerCase().trim();
  return ADMIN_EMAILS.some((adminEmail) => adminEmail.toLowerCase().trim() === clean);
}
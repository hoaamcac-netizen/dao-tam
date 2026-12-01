import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  type Firestore,
} from "firebase/firestore";
import { getStorage } from "firebase/storage";
import { getAnalytics, isSupported } from "firebase/analytics";

// Ghi thẳng cấu hình dự án dao-tam để không bao giờ lỗi build trên GitHub / Cloudflare Pages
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

// Khởi tạo Analytics an toàn trên trình duyệt
export let analytics: any = null;
if (typeof window !== "undefined") {
  isSupported()
    .then((yes) => {
      if (yes) analytics = getAnalytics(app);
    })
    .catch(() => {});
}

// 2. Khởi tạo Firestore an toàn & tối ưu mạng di động
let db: Firestore;
try {
  db = initializeFirestore(app, {
    experimentalAutoDetectLongPolling: true,
  });
} catch {
  db = getFirestore(app);
}

const storage = getStorage(app);
storage.maxUploadRetryTime = 8000;
storage.maxOperationRetryTime = 8000;
const auth = getAuth(app);

export { db, auth, storage };

// 3. Tắt App Check để không bị chặn kết nối trên Cloudflare Pages
export let appCheck: any = null;
export function initFirebaseAppCheck() {
  return null;
}

// 4. Đăng nhập Google
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });
export const GOOGLE_OAUTH_CLIENT_ID = firebaseConfig.oAuthClientId;

// 5. Danh sách 2 Quản Trị Viên (Admin) chính thức duy nhất
export const ADMIN_EMAILS: string[] = [
  "hoaamcac@gmail.com",
  "meoyeutien22@gmail.com",
];

export function checkIsAdmin(email?: string | null): boolean {
  if (!email) return false;
  const clean = email.toLowerCase().trim();
  return ADMIN_EMAILS.some((adminEmail) => adminEmail.toLowerCase().trim() === clean);
}
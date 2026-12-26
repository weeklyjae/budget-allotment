import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  onSnapshot
} from 'firebase/firestore';

export const getStoredFirebaseConfig = () => {
  const customConfig = localStorage.getItem('custom_firebase_config');
  if (customConfig) {
    try {
      const parsed = JSON.parse(customConfig);
      if (parsed.apiKey && parsed.projectId) {
        return parsed;
      }
    } catch (e) {
      console.error("Failed to parse custom Firebase config:", e);
    }
  }

  const envConfig = {
    apiKey: "AIzaSyDml5fxMIUBZyLTJgN5kfW4MAK2loglGn8",
    authDomain: "budget-allotment.firebaseapp.com",
    projectId: "budget-allotment",
    storageBucket: "budget-allotment.firebasestorage.app",
    messagingSenderId: "610023721578",
    appId: "1:610023721578:web:4f4f151910f96e95f35813",
    measurementId: "G-2ZSWXBR5GK"
  };

  return envConfig;
};

export const isFirebaseConfigValid = (config) => {
  return Boolean(config && config.apiKey && config.apiKey.trim() !== "" && config.projectId && config.projectId.trim() !== "");
};

const config = getStoredFirebaseConfig();
export const hasValidConfig = isFirebaseConfigValid(config);

let appInstance = null;
let authInstance = null;
let dbInstance = null;
let googleProviderInstance = null;

if (hasValidConfig) {
  try {
    appInstance = getApps().length > 0 ? getApps()[0] : initializeApp(config);
    authInstance = getAuth(appInstance);
    dbInstance = getFirestore(appInstance);
    googleProviderInstance = new GoogleAuthProvider();
  } catch (err) {
    console.error("Firebase init failed:", err);
  }
}

export const app = appInstance;
export const auth = authInstance;
export const db = dbInstance;
export const googleProvider = googleProviderInstance;

export {
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  doc,
  setDoc,
  getDoc,
  onSnapshot
};

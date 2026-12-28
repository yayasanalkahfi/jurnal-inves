
import {
  startRegistration,
  startAuthentication
} from "https://esm.sh/@simplewebauthn/browser@13.3.0";

import {
  signInWithCustomToken
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

const DEVICE_STORAGE_KEY = "jurnal-investasi-passkey-device-id";

async function api(action, data = {}, idToken = "") {
  const headers = {
    "Content-Type": "application/json"
  };

  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }

  const response = await fetch("/api/passkey", {
    method: "POST",
    headers,
    body: JSON.stringify({ action, ...data })
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(result.error || "Permintaan Passkey gagal.");
  }

  return result;
}

function checkSupport() {
  if (!window.isSecureContext || !window.PublicKeyCredential) {
    throw new Error(
      "Passkey tidak didukung pada browser atau koneksi ini."
    );
  }
}

function createRandomId() {
  if (crypto.randomUUID) {
    return crypto.randomUUID().replace(/-/g, "");
  }

  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);

  return Array.from(bytes)
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function getCurrentDeviceId() {
  let deviceId = localStorage.getItem(DEVICE_STORAGE_KEY);

  if (!deviceId || !/^[a-zA-Z0-9_-]{16,100}$/.test(deviceId)) {
    deviceId = createRandomId();
    localStorage.setItem(DEVICE_STORAGE_KEY, deviceId);
  }

  return deviceId;
}

function getDeviceName() {
  const ua = navigator.userAgent || "";
  const platform = navigator.userAgentData?.platform ||
    navigator.platform || "";

  let device = "Perangkat";

  if (/Android/i.test(ua)) {
    device = "Android";
  } else if (/iPhone/i.test(ua)) {
    device = "iPhone";
  } else if (/iPad/i.test(ua)) {
    device = "iPad";
  } else if (/Windows/i.test(ua)) {
    device = "Windows";
  } else if (/Macintosh|Mac OS/i.test(ua)) {
    device = "Mac";
  } else if (/Linux/i.test(ua)) {
    device = "Linux";
  } else if (platform) {
    device = platform;
  }

  let browser = "Browser";

  if (/Edg\//i.test(ua)) {
    browser = "Edge";
  } else if (/Chrome\//i.test(ua)) {
    browser = "Chrome";
  } else if (/Firefox\//i.test(ua)) {
    browser = "Firefox";
  } else if (/Safari\//i.test(ua)) {
    browser = "Safari";
  }

  return `${device} • ${browser}`.slice(0, 60);
}

async function getAuthenticatedUser(auth) {
  const user = auth.currentUser;

  if (!user) {
    throw new Error("Silakan masuk terlebih dahulu.");
  }

  const idToken = await user.getIdToken(true);

  return { user, idToken };
}

export async function registerPasskey(auth, role) {
  checkSupport();

  const { idToken } = await getAuthenticatedUser(auth);
  const deviceId = getCurrentDeviceId();
  const deviceName = getDeviceName();

  const data = await api(
    "register-options",
    { role, deviceId, deviceName },
    idToken
  );

  const response = await startRegistration({
    optionsJSON: data.options
  });

  return await api(
    "register-verify",
    {
      role,
      deviceId,
      challengeId: data.challengeId,
      response
    },
    idToken
  );
}

export async function loginWithPasskey(auth, role) {
  checkSupport();

  const data = await api("auth-options", { role });

  const response = await startAuthentication({
    optionsJSON: data.options
  });

  const result = await api("auth-verify", {
    role,
    challengeId: data.challengeId,
    response
  });

  if (!result.customToken) {
    throw new Error("Token Firebase tidak diterima.");
  }

  const credential = await signInWithCustomToken(
    auth,
    result.customToken
  );

  return credential.user;
}

export async function hasPasskey(auth, role) {
  const { idToken } = await getAuthenticatedUser(auth);

  const result = await api(
    "passkey-status",
    { role, deviceId: getCurrentDeviceId() },
    idToken
  );

  return result.registered === true;
}

export async function listPasskeys(auth, role) {
  const { idToken } = await getAuthenticatedUser(auth);

  const result = await api(
    "passkey-list",
    { role },
    idToken
  );

  return Array.isArray(result.credentials)
    ? result.credentials
    : [];
}

export async function revokePasskey(auth, role, credentialId) {
  if (!credentialId) {
    throw new Error("ID Passkey tidak valid.");
  }

  const { idToken } = await getAuthenticatedUser(auth);

  return await api(
    "passkey-revoke",
    { role, credentialId },
    idToken
  );
}

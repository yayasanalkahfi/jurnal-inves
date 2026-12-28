
import {
  startRegistration,
  startAuthentication
} from "https://esm.sh/@simplewebauthn/browser@13.3.0";

import { signInWithCustomToken } from
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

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

export async function registerPasskey(auth, role) {
  checkSupport();

  const user = auth.currentUser;
  if (!user) throw new Error("Silakan masuk terlebih dahulu.");

  const idToken = await user.getIdToken(true);

  const data = await api("register-options", { role }, idToken);

  const response = await startRegistration({
    optionsJSON: data.options
  });

  return await api("register-verify", {
    role,
    challengeId: data.challengeId,
    response
  }, idToken);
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
  const user = auth.currentUser;

  if (!user) {
    throw new Error("Silakan masuk terlebih dahulu.");
  }

  const idToken = await user.getIdToken();

  const result = await api(
    "passkey-status",
    { role },
    idToken
  );

  return result.registered === true;
}

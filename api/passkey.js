
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse
} from "@simplewebauthn/server";
import { randomUUID, createHash } from "node:crypto";

const RP_ID = "jurnal-inves.vercel.app";
const ORIGIN = "https://jurnal-inves.vercel.app";
const RP_NAME = "Jurnal Investasi";
const CHALLENGE_TTL = 5 * 60 * 1000;

function initializeFirebaseAdmin() {
  if (getApps().length) return getApps()[0];

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON belum diatur.");

  const serviceAccount = JSON.parse(raw);
  serviceAccount.private_key = serviceAccount.private_key?.replace(/\\n/g, "\n");

  return initializeApp({
    credential: cert(serviceAccount),
    projectId: "jurnal-inves"
  });
}

const adminApp = initializeFirebaseAdmin();
const adminAuth = getAuth(adminApp);
const db = getFirestore(adminApp);

function emailForRole(role) {
  if (role === "admin") return process.env.ADMIN_EMAIL;
  if (role === "access") return process.env.ACCESS_EMAIL;
  return null;
}

function send(res, status, data) {
  return res.status(status).json(data);
}

function getBearer(req) {
  const value = req.headers.authorization || "";
  return value.startsWith("Bearer ") ? value.slice(7) : "";
}

async function requireRole(req, role) {
  const token = getBearer(req);
  if (!token) throw new Error("Autentikasi diperlukan.");

  const decoded = await adminAuth.verifyIdToken(token);
  const expectedEmail = emailForRole(role);

  if (!expectedEmail || decoded.email !== expectedEmail) {
    throw new Error("Akun tidak memiliki izin untuk tindakan ini.");
  }

  return decoded;
}

async function saveChallenge(data) {
  const id = randomUUID();

  await db.collection("webauthn_challenges").doc(id).set({
    ...data,
    createdAt: Date.now(),
    expiresAt: Date.now() + CHALLENGE_TTL
  });

  return id;
}

async function consumeChallenge(id, purpose, role) {
  if (!id) throw new Error("Challenge tidak ditemukan.");

  const ref = db.collection("webauthn_challenges").doc(id);

  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);

    if (!snap.exists) throw new Error("Challenge sudah digunakan atau tidak tersedia.");

    const data = snap.data();

    if (
      data.purpose !== purpose ||
      data.role !== role ||
      Date.now() > data.expiresAt
    ) {
      tx.delete(ref);
      throw new Error("Challenge kedaluwarsa atau tidak valid.");
    }

    tx.delete(ref);
    return data;
  });
}

async function handleRegisterOptions(req, res, body) {
  const role = body.role;
  const user = await requireRole(req, role);

  const existing = await db.collection("webauthn_credentials")
    .where("uid", "==", user.uid)
    .get();

  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: RP_ID,
    userID: Buffer.from(user.uid),
    userName: user.email,
    userDisplayName: role === "admin" ? "Pengelola Jurnal" : "Pengguna Jurnal",
    attestationType: "none",
    excludeCredentials: existing.docs.map(d => ({
      id: d.id,
      transports: d.data().transports || []
    })),
    authenticatorSelection: {
      residentKey: "preferred",
      userVerification: "required"
    }
  });

  const challengeId = await saveChallenge({
    challenge: options.challenge,
    purpose: "register",
    role,
    uid: user.uid
  });

  return send(res, 200, { options, challengeId });
}

async function handleRegisterVerify(req, res, body) {
  const role = body.role;
  const user = await requireRole(req, role);

  const saved = await consumeChallenge(
    body.challengeId,
    "register",
    role
  );

  if (saved.uid !== user.uid) {
    throw new Error("Identitas pendaftaran tidak cocok.");
  }

  const verification = await verifyRegistrationResponse({
    response: body.response,
    expectedChallenge: saved.challenge,
    expectedOrigin: ORIGIN,
    expectedRPID: RP_ID,
    requireUserVerification: true
  });

  if (!verification.verified || !verification.registrationInfo) {
    throw new Error("Pendaftaran Passkey gagal diverifikasi.");
  }

  const info = verification.registrationInfo;
  const credential = info.credential;

  await db.collection("webauthn_credentials").doc(credential.id).set({
    uid: user.uid,
    email: user.email,
    role,
    publicKey: Buffer.from(credential.publicKey).toString("base64"),
    counter: credential.counter,
    transports: credential.transports || [],
    deviceType: info.credentialDeviceType,
    backedUp: info.credentialBackedUp,
    createdAt: Date.now()
  });

  return send(res, 200, {
    verified: true,
    message: "Passkey berhasil didaftarkan."
  });
}

async function handleAuthOptions(req, res, body) {
  const role = body.role;
  const email = emailForRole(role);

  if (!email) throw new Error("Jenis akun tidak valid.");

  const user = await adminAuth.getUserByEmail(email);

  if (user.disabled) throw new Error("Akun dinonaktifkan.");

  const credentials = await db.collection("webauthn_credentials")
    .where("uid", "==", user.uid)
    .get();

  const passkeys = credentials.docs
    .filter(d => d.data().role === role)
    .map(d => ({ id: d.id, ...d.data() }));

  if (!passkeys.length) {
    throw new Error("Passkey belum didaftarkan untuk akun ini.");
  }

  const options = await generateAuthenticationOptions({
    rpID: RP_ID,
    userVerification: "required",
    allowCredentials: passkeys.map(p => ({
      id: p.id,
      transports: p.transports || []
    }))
  });

  const challengeId = await saveChallenge({
    challenge: options.challenge,
    purpose: "authenticate",
    role,
    uid: user.uid
  });

  return send(res, 200, { options, challengeId });
}

async function handleAuthVerify(req, res, body) {
  const role = body.role;

  const saved = await consumeChallenge(
    body.challengeId,
    "authenticate",
    role
  );

  const credentialId = body.response?.id;
  if (!credentialId) throw new Error("Credential tidak ditemukan.");

  const ref = db.collection("webauthn_credentials").doc(credentialId);
  const snap = await ref.get();

  if (!snap.exists) throw new Error("Passkey tidak terdaftar.");

  const passkey = snap.data();

  if (passkey.uid !== saved.uid || passkey.role !== role) {
    throw new Error("Passkey tidak cocok dengan akun yang diminta.");
  }

  const verification = await verifyAuthenticationResponse({
    response: body.response,
    expectedChallenge: saved.challenge,
    expectedOrigin: ORIGIN,
    expectedRPID: RP_ID,
    requireUserVerification: true,
    credential: {
      id: credentialId,
      publicKey: new Uint8Array(Buffer.from(passkey.publicKey, "base64")),
      counter: passkey.counter,
      transports: passkey.transports || []
    }
  });

  if (!verification.verified) {
    throw new Error("Verifikasi Passkey gagal.");
  }

  await ref.update({
    counter: verification.authenticationInfo.newCounter,
    lastUsedAt: Date.now()
  });

  const account = await adminAuth.getUser(saved.uid);

  if (account.disabled || account.email !== emailForRole(role)) {
    throw new Error("Akun tidak diizinkan.");
  }

  const customToken = await adminAuth.createCustomToken(account.uid);

  return send(res, 200, { verified: true, customToken });
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return send(res, 405, { error: "Method tidak diizinkan." });
  }

  if (req.headers.origin !== ORIGIN) {
    return send(res, 403, { error: "Origin tidak diizinkan." });
  }

  try {
    const body = typeof req.body === "string"
      ? JSON.parse(req.body)
      : req.body || {};

    switch (body.action) {
      case "register-options":
        return await handleRegisterOptions(req, res, body);

      case "register-verify":
        return await handleRegisterVerify(req, res, body);

      case "auth-options":
        return await handleAuthOptions(req, res, body);

      case "auth-verify":
        return await handleAuthVerify(req, res, body);

      default:
        return send(res, 400, { error: "Tindakan tidak dikenal." });
    }
  } catch (error) {
    console.error("Passkey API:", error);
    return send(res, 400, {
      error: error.message || "Terjadi kesalahan pada server."
    });
  }
}

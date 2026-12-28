import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const HEX_KEY_REGEX = /^[0-9a-fA-F]{64}$/;
const HEX_STRING_REGEX = /^[0-9a-fA-F]+$/;

export interface EncryptedSecretPayload {
  encrypted_payload: string;
  encryption_iv: string;
  encryption_auth_tag: string;
}

/**
 * Reports whether MASTER_VAULT_KEY is present and matches the expected 32-byte hex format
 * without exposing any secret material.
 */
export function isVaultKeyConfigured(): boolean {
  const keyHex = process.env.MASTER_VAULT_KEY;
  return Boolean(keyHex && HEX_KEY_REGEX.test(keyHex));
}

function getMasterVaultKey(): Buffer {
  const keyHex = process.env.MASTER_VAULT_KEY;

  if (!keyHex || !HEX_KEY_REGEX.test(keyHex)) {
    throw new Error(
      "MASTER_VAULT_KEY must be defined as a 64-character hexadecimal string (32 bytes)."
    );
  }

  const keyBuffer = Buffer.from(keyHex, "hex");
  if (keyBuffer.length !== 32) {
    throw new Error("MASTER_VAULT_KEY must decode to exactly 32 bytes.");
  }

  return keyBuffer;
}

/**
 * Encrypts a UTF-8 plaintext secret using AES-256-GCM and MASTER_VAULT_KEY.
 */
export function encryptSecret(plainText: string): EncryptedSecretPayload {
  const key = getMasterVaultKey();
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plainText, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    encrypted_payload: encrypted.toString("hex"),
    encryption_iv: iv.toString("hex"),
    encryption_auth_tag: authTag.toString("hex"),
  };
}

/**
 * Decrypts an AES-256-GCM hex payload encrypted with encryptSecret.
 */
export function decryptSecret(payload: EncryptedSecretPayload): string {
  const { encrypted_payload, encryption_iv, encryption_auth_tag } = payload;

  if (
    !HEX_STRING_REGEX.test(encryption_iv) ||
    !HEX_STRING_REGEX.test(encryption_auth_tag) ||
    (encrypted_payload.length > 0 && !HEX_STRING_REGEX.test(encrypted_payload))
  ) {
    throw new Error("Invalid hexadecimal format in encrypted secret payload.");
  }

  const key = getMasterVaultKey();
  const iv = Buffer.from(encryption_iv, "hex");
  const authTag = Buffer.from(encryption_auth_tag, "hex");
  const encrypted = Buffer.from(encrypted_payload, "hex");

  if (iv.length !== IV_LENGTH_BYTES) {
    throw new Error("Invalid initialization vector length.");
  }

  if (authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error("Invalid authentication tag length.");
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);

  return decrypted.toString("utf8");
}

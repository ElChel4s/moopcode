export type AuthModuleTier = "ESENCIAL" | "CONTROL" | "PRO";

export type AuthDeploymentMode = "STRICT_SINGLE_ADMIN" | "MULTI_TENANT_RBAC";

export type AuthLoginMethod =
  | "EMAIL_PASSWORD"
  | "USERNAME_PASSWORD"
  | "PASSKEY_WEBAUTHN"
  | "PIN_PAD"
  | "GOOGLE_OAUTH"
  | "MAGIC_LINK";

export type AuthRecoveryMethod =
  | "EMAIL_LINK"
  | "PHONE_OTP"
  | "ADMIN_RESET"
  | "SUPERVISOR_APPROVAL"
  | "SECURITY_PIN";

export type AuthMfaPolicy =
  | "DISABLED"
  | "OPTIONAL"
  | "REQUIRED_FOR_ADMINS"
  | "REQUIRED_ALL";

export type AuthMfaChannel =
  | "TOTP_APP"
  | "EMAIL_OTP"
  | "WHATSAPP_OTP"
  | "PASSKEY_2FA"
  | "BACKUP_CODES";

export type AuthLogStatus =
  | "SUCCESS"
  | "FAILED"
  | "LOCKED"
  | "MFA_REQUIRED"
  | "MFA_VERIFIED"
  | "MFA_FAILED"
  | "UNAUTHORIZED_UID"
  | "PASSWORD_CHANGED"
  | "SESSION_REVOKED"
  | "PASSKEY_REGISTERED"
  | "PASSKEY_REMOVED";

export type AuthRecoveryStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "COMPLETED"
  | "EXPIRED";

export interface AuthSessionPolicy {
  maxFailedAttempts: number;
  lockoutMinutes: number;
  idleTimeoutMinutes: number;
}

export interface AuthRequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
  sessionFingerprint?: string;
}

export interface AuthUserProfile {
  user_id: string;
  email: string | null;
  username: string | null;
  secondary_email: string | null;
  primary_phone: string | null;
  secondary_phone: string | null;
  preferred_mfa_channel: AuthMfaChannel;
  quick_pin_hash?: string | null;
  recovery_pin_hash?: string | null;
  backup_codes_hashes: string[];
  must_change_password: boolean;
  failed_attempts_count: number;
  locked_until: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuthRole {
  id: string;
  tenant_id: string | null;
  slug: string;
  name: string;
  description: string | null;
  is_system: boolean;
  created_at: string;
}

export interface AuthUserPermissionSummary {
  roleSlug: string;
  roleName: string;
  tenantId: string | null;
  permissions: string[];
}

export interface AuthSecurityLog {
  id: string;
  user_id: string | null;
  identifier: string;
  login_method: AuthLoginMethod;
  status: AuthLogStatus;
  ip_address: string | null;
  user_agent: string | null;
  failure_reason: string | null;
  created_at: string;
}

export interface AuthActiveSession {
  id: string;
  user_id: string;
  session_fingerprint: string;
  device_label: string;
  ip_address: string | null;
  user_agent: string | null;
  last_active_at: string;
  expires_at: string | null;
  is_revoked: boolean;
  revoked_at: string | null;
  created_at: string;
  is_current?: boolean;
}

export interface AuthRecoveryRequest {
  id: string;
  target_user_id: string | null;
  target_identifier: string;
  recovery_channel: AuthRecoveryMethod;
  status: AuthRecoveryStatus;
  requested_ip: string | null;
  requested_user_agent: string | null;
  approved_by_user_id: string | null;
  approved_at: string | null;
  expires_at: string;
  notes: string | null;
  created_at: string;
}

export interface AuthWebAuthnCredential {
  id: string;
  user_id: string;
  credential_id: string;
  public_key?: string | null;
  counter: number;
  friendly_name: string;
  device_type: string | null;
  transports: string[];
  last_used_at: string | null;
  created_at: string;
}

export interface MfaTotpEnrollment {
  factorId: string;
  qrCodeSvg: string;
  secret: string;
  uri: string;
}

export interface MfaFactorSummary {
  id: string;
  friendlyName: string | null;
  factorType: "totp" | "phone" | "webauthn";
  status: "verified" | "unverified";
  createdAt: string;
}

export type SignInResult =
  | {
      success: true;
      userId: string;
      email: string | null;
      requiresMfa: true;
      factorId: string;
    }
  | {
      success: true;
      userId: string;
      email: string | null;
      requiresMfa: false;
      mustChangePassword?: boolean;
    }
  | {
      success: false;
      error: string;
      lockedUntil?: string | null;
    };

export interface SecurityDashboardData {
  userId: string;
  email: string | null;
  currentAal: string;
  nextAal: string;
  profile: AuthUserProfile;
  mfaFactors: MfaFactorSummary[];
  passkeys: AuthWebAuthnCredential[];
  activeSessions: AuthActiveSession[];
  loginLogs: AuthSecurityLog[];
}

import type {
  AuthActiveSession,
  AuthLogStatus,
  AuthRecoveryRequest,
  AuthRequestMeta,
  AuthSecurityLog,
  AuthUserPermissionSummary,
  AuthUserProfile,
  AuthWebAuthnCredential,
  MfaFactorSummary,
  MfaTotpEnrollment,
  SignInResult,
} from "./types";
import type {
  RequestCascadeRecoveryInput,
  UpdateSecurityProfileParsed,
} from "./schemas";

export interface IAuthProvider {
  signInWithPassword(
    identifier: string,
    password: string,
    meta?: AuthRequestMeta
  ): Promise<SignInResult>;

  signInWithGoogle(
    redirectTo: string
  ): Promise<{ url: string | null; error?: string }>;

  enrollTotpMfa(
    friendlyName?: string
  ): Promise<{ data: MfaTotpEnrollment | null; error?: string }>;

  verifyTotpMfa(
    factorId: string,
    code: string,
    meta?: AuthRequestMeta
  ): Promise<{ success: boolean; error?: string }>;

  unenrollMfa(
    factorId: string,
    totpCode?: string
  ): Promise<{ success: boolean; requiresAal2?: boolean; error?: string }>;

  listMfaFactors(): Promise<MfaFactorSummary[]>;

  changePassword(
    currentPassword: string,
    newPassword: string,
    meta?: AuthRequestMeta
  ): Promise<{ success: boolean; error?: string }>;

  getSecurityProfile(userId: string): Promise<AuthUserProfile>;

  updateSecurityProfile(
    userId: string,
    data: UpdateSecurityProfileParsed
  ): Promise<{ data: AuthUserProfile | null; error?: string }>;

  getActiveSessions(
    userId: string,
    currentFingerprint?: string
  ): Promise<AuthActiveSession[]>;

  revokeSession(
    sessionId: string
  ): Promise<{ success: boolean; error?: string }>;

  revokeAllOtherSessions(
    userId: string,
    currentFingerprint: string
  ): Promise<{ success: boolean; revokedCount: number; error?: string }>;

  getLoginLogs(userId: string, limit?: number): Promise<AuthSecurityLog[]>;

  requestRecovery(
    input: RequestCascadeRecoveryInput,
    meta?: AuthRequestMeta
  ): Promise<{ data: AuthRecoveryRequest | null; error?: string }>;

  approveRecoveryRequest(
    requestId: string,
    approverUserId: string
  ): Promise<{ success: boolean; error?: string }>;

  sendPasswordRecoveryEmail(
    email: string,
    redirectTo: string,
    meta?: AuthRequestMeta
  ): Promise<{ success: boolean; error?: string }>;

  completePasswordReset(
    newPassword: string,
    meta?: AuthRequestMeta
  ): Promise<{ success: boolean; error?: string }>;

  registerPasskeyRecord(
    userId: string,
    data: {
      credentialId: string;
      publicKey?: string | null;
      counter?: number;
      friendlyName: string;
      deviceType?: string | null;
      transports?: string[];
    },
    meta?: AuthRequestMeta
  ): Promise<{ data: AuthWebAuthnCredential | null; error?: string }>;

  listPasskeyRecords(userId: string): Promise<AuthWebAuthnCredential[]>;

  removePasskeyRecord(
    userId: string,
    recordId: string,
    meta?: AuthRequestMeta
  ): Promise<{
    success: boolean;
    deletedCredentialId?: string;
    error?: string;
  }>;

  logPasskeyLoginAttempt(
    userId: string | null,
    identifier: string,
    status: AuthLogStatus,
    meta?: AuthRequestMeta,
    failureReason?: string | null
  ): Promise<void>;

  getUserRolesAndPermissions(
    userId: string,
    tenantId?: string
  ): Promise<AuthUserPermissionSummary[]>;
}

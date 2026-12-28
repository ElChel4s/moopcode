import type {
  AuthDeploymentMode,
  AuthLoginMethod,
  AuthMfaChannel,
  AuthMfaPolicy,
  AuthModuleTier,
  AuthRecoveryMethod,
  AuthSessionPolicy,
} from "./domain/types";

export interface AuthModuleConfig {
  tier: AuthModuleTier;
  deploymentMode: AuthDeploymentMode;
  allowedAdminUid: string | undefined;
  usernameAliasDomain: string;
  redirectAfterLogin: string;
  loginMethods: readonly AuthLoginMethod[];
  recoveryMethods: readonly AuthRecoveryMethod[];
  mfaPolicy: AuthMfaPolicy;
  mfaChannels: readonly AuthMfaChannel[];
  sessionPolicy: AuthSessionPolicy;
}

export const AUTH_CONFIG: AuthModuleConfig = {
  tier: "PRO",
  deploymentMode: "STRICT_SINGLE_ADMIN",
  allowedAdminUid: process.env.MOOPCODE_ADMIN_UID,
  usernameAliasDomain: "moopcode.internal",
  redirectAfterLogin: "/dashboard",
  loginMethods: ["EMAIL_PASSWORD", "PASSKEY_WEBAUTHN"],
  recoveryMethods: ["EMAIL_LINK", "SECURITY_PIN"],
  mfaPolicy: "OPTIONAL",
  mfaChannels: ["TOTP_APP", "PASSKEY_2FA", "BACKUP_CODES"],
  sessionPolicy: {
    maxFailedAttempts: 5,
    lockoutMinutes: 15,
    idleTimeoutMinutes: 120,
  },
};

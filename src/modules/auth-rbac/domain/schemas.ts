import { z } from "zod";

const EMAIL_CHECK = z.email();
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,40}$/;
const PHONE_REGEX = /^\+?[0-9\s()-]{7,20}$/;

export const mfaChannelEnum = z.enum([
  "TOTP_APP",
  "EMAIL_OTP",
  "WHATSAPP_OTP",
  "PASSKEY_2FA",
  "BACKUP_CODES",
]);

export const recoveryMethodEnum = z.enum([
  "EMAIL_LINK",
  "PHONE_OTP",
  "ADMIN_RESET",
  "SUPERVISOR_APPROVAL",
  "SECURITY_PIN",
]);

export const loginWithPasswordSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(3, "Ingresa tu correo electrónico o nombre de usuario.")
    .max(160, "El identificador excede la longitud permitida.")
    .refine(
      (val) =>
        val.includes("@")
          ? EMAIL_CHECK.safeParse(val).success
          : USERNAME_REGEX.test(val),
      {
        message: "Ingresa un correo electrónico válido o un usuario válido.",
      }
    ),
  password: z
    .string()
    .min(8, "La contraseña debe tener al menos 8 caracteres.")
    .max(128, "La contraseña excede la longitud máxima."),
});

export const loginWithPinSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(3, "Ingresa tu correo electrónico o usuario.")
    .max(160, "El identificador excede la longitud permitida."),
  pin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, "El PIN debe contener entre 4 y 6 dígitos numéricos."),
});

export const verifyMfaSchema = z.object({
  factorId: z
    .string()
    .trim()
    .min(1, "El identificador del factor MFA es obligatorio."),
  code: z
    .string()
    .trim()
    .regex(
      /^(\d{6}|[A-Za-z0-9-]{8,16})$/,
      "Ingresa un código de 6 dígitos o un código de respaldo válido."
    ),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string()
      .min(8, "Ingresa tu contraseña actual (mínimo 8 caracteres)."),
    newPassword: z
      .string()
      .min(10, "La nueva contraseña debe tener al menos 10 caracteres.")
      .max(128, "La nueva contraseña excede la longitud máxima."),
    confirmPassword: z
      .string()
      .min(10, "Confirma tu nueva contraseña."),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "La confirmación no coincide con la nueva contraseña.",
    path: ["confirmPassword"],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: "La nueva contraseña debe ser distinta a la actual.",
    path: ["newPassword"],
  });

export const updateSecurityProfileSchema = z.object({
  username: z
    .union([
      z
        .string()
        .trim()
        .regex(
          /^[a-zA-Z0-9._-]{3,32}$/,
          "El nombre de usuario debe tener entre 3 y 32 caracteres (letras, números, punto, guion)."
        ),
      z.literal(""),
      z.null(),
    ])
    .transform((val) => (val && val.length > 0 ? val : null)),
  secondary_email: z
    .union([
      z.email("Ingresa un correo electrónico secundario válido."),
      z.literal(""),
      z.null(),
    ])
    .transform((val) => (val && val.length > 0 ? val : null)),
  primary_phone: z
    .union([
      z
        .string()
        .trim()
        .regex(PHONE_REGEX, "Ingresa un número telefónico principal válido."),
      z.literal(""),
      z.null(),
    ])
    .transform((val) => (val && val.length > 0 ? val : null)),
  secondary_phone: z
    .union([
      z
        .string()
        .trim()
        .regex(PHONE_REGEX, "Ingresa un número telefónico secundario válido."),
      z.literal(""),
      z.null(),
    ])
    .transform((val) => (val && val.length > 0 ? val : null)),
  preferred_mfa_channel: mfaChannelEnum,
});

export const requestCascadeRecoverySchema = z.object({
  target_identifier: z
    .string()
    .trim()
    .min(3, "Ingresa el correo o usuario que requiere recuperación.")
    .max(160, "El identificador excede la longitud máxima."),
  recovery_channel: recoveryMethodEnum,
  notes: z
    .string()
    .trim()
    .max(300, "Las notas no pueden exceder 300 caracteres.")
    .optional(),
});

export const sendPasswordRecoveryEmailSchema = z.object({
  email: z.email("Ingresa un correo electrónico válido."),
});

export const completePasswordResetSchema = z
  .object({
    newPassword: z
      .string()
      .min(10, "La nueva contraseña debe tener al menos 10 caracteres.")
      .max(128, "La nueva contraseña excede la longitud máxima."),
    confirmPassword: z
      .string()
      .min(10, "Confirma tu nueva contraseña.")
      .optional(),
  })
  .refine(
    (data) =>
      data.confirmPassword === undefined ||
      data.newPassword === data.confirmPassword,
    {
      message: "La confirmación no coincide con la nueva contraseña.",
      path: ["confirmPassword"],
    }
  );

export const finalizePasskeyEnrollmentSchema = z.object({
  credentialId: z
    .string()
    .trim()
    .min(1, "El identificador de credencial Passkey es obligatorio."),
  friendlyName: z
    .string()
    .trim()
    .min(2, "Asigna un nombre de al menos 2 caracteres para el dispositivo.")
    .max(120, "El nombre del dispositivo no debe superar 120 caracteres."),
  deviceType: z.string().trim().max(120).nullable().optional(),
  transports: z.array(z.string().trim().max(40)).max(10).optional(),
});

export type LoginWithPasswordInput = z.infer<typeof loginWithPasswordSchema>;
export type LoginWithPinInput = z.infer<typeof loginWithPinSchema>;
export type VerifyMfaInput = z.infer<typeof verifyMfaSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type UpdateSecurityProfileInput = z.input<
  typeof updateSecurityProfileSchema
>;
export type UpdateSecurityProfileParsed = z.output<
  typeof updateSecurityProfileSchema
>;
export type RequestCascadeRecoveryInput = z.infer<
  typeof requestCascadeRecoverySchema
>;
export type SendPasswordRecoveryEmailInput = z.infer<
  typeof sendPasswordRecoveryEmailSchema
>;
export type CompletePasswordResetInput = z.infer<
  typeof completePasswordResetSchema
>;
export type FinalizePasskeyEnrollmentInput = z.infer<
  typeof finalizePasskeyEnrollmentSchema
>;

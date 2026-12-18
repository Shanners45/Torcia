// Torcia staff roles. Pure module (safe to import in client components for showing/hiding UI;
// every permission is enforced again on the server).

export type AdminRole = "super_admin" | "admin" | "finance" | "support"

export type AdminPermission =
  | "overview.read"
  | "merchants.read"
  | "kyc.review"
  | "kyc.documents"
  | "merchants.suspend"
  | "merchants.limits"
  | "subscriptions.read"
  | "subscriptions.manage"
  | "notifications.send"
  | "notifications.broadcast"
  | "audit.read"
  | "admins.manage"
  | "support.read"
  | "support.reply"

const MATRIX: Record<AdminRole, AdminPermission[]> = {
  super_admin: [
    "overview.read", "merchants.read", "kyc.review", "kyc.documents", "merchants.suspend", "merchants.limits",
    "subscriptions.read", "subscriptions.manage", "notifications.send", "notifications.broadcast", "audit.read", "admins.manage",
    "support.read", "support.reply",
  ],
  admin: [
    "overview.read", "merchants.read", "kyc.review", "kyc.documents", "merchants.suspend", "merchants.limits",
    "subscriptions.read", "notifications.send", "notifications.broadcast", "audit.read", "support.read", "support.reply",
  ],
  finance: ["overview.read", "merchants.read", "subscriptions.read", "subscriptions.manage", "notifications.send", "audit.read", "support.read", "support.reply"],
  support: ["overview.read", "merchants.read", "kyc.documents", "subscriptions.read", "notifications.send", "support.read", "support.reply"],
}

export const ROLE_LABEL: Record<AdminRole, string> = {
  super_admin: "Super admin", admin: "Admin", finance: "Finance", support: "Support",
}

export const can = (role: AdminRole | null | undefined, perm: AdminPermission) => !!role && MATRIX[role]?.includes(perm)

/** Actions that need a fresh authenticator code even inside a 2FA session. */
export const STEP_UP: AdminPermission[] = ["merchants.suspend", "merchants.limits", "subscriptions.manage", "admins.manage"]

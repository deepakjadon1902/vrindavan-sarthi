export type AdminPermission =
  | 'manage_admins'
  | 'manage_properties'
  | 'manage_partners'
  | 'manage_careers'
  | 'manage_bookings'
  | 'manage_finance'
  | 'manage_refunds'
  | 'manage_users'
  | 'manage_support'
  | 'view_reports'
  | 'view_audit_logs'
  | 'view_bookings'
  | 'view_customers'
  | 'view_partner_kyc'
  | 'view_finance'
  | 'view_reconciliation'
  | 'manage_reconciliation'
  | 'view_refunds'
  | 'initiate_refunds'
  | 'approve_refunds'
  | 'approve_payments'
  | 'manage_settlements'
  | 'view_partner_bank_details'
  | 'verify_partner_bank_details'
  | 'view_account_deletion_requests'
  | 'approve_account_data_retention';

const FINANCE_ALL: AdminPermission[] = [
  'manage_finance', 'manage_refunds', 'manage_settlements', 'view_reports',
  'view_finance', 'view_reconciliation', 'manage_reconciliation', 'view_refunds',
  'initiate_refunds', 'approve_refunds', 'approve_payments',
  'view_partner_bank_details', 'verify_partner_bank_details',
];

export const ADMIN_ROLE_PERMISSIONS: Record<string, AdminPermission[]> = {
  super_admin: ['manage_admins', 'manage_properties', 'manage_partners', 'manage_careers', 'manage_bookings', ...FINANCE_ALL, 'manage_users', 'manage_support', 'view_reports', 'view_audit_logs', 'view_bookings', 'view_customers', 'view_partner_kyc', 'view_account_deletion_requests', 'approve_account_data_retention'],
  finance_admin: ['manage_bookings', 'view_reports', 'view_bookings', 'view_audit_logs', ...FINANCE_ALL],
  finance_viewer: ['view_reports', 'view_finance', 'view_reconciliation', 'view_refunds'],
  refund_operator: ['view_reports', 'view_finance', 'view_refunds', 'initiate_refunds'],
  refund_approver: ['view_reports', 'view_finance', 'view_refunds', 'approve_refunds'],
  reconciliation_admin: ['view_reports', 'view_finance', 'view_reconciliation', 'manage_reconciliation'],
  settlement_admin: ['view_reports', 'view_finance', 'manage_settlements', 'view_partner_bank_details'],
  bank_verifier: ['view_reports', 'view_partner_bank_details', 'verify_partner_bank_details'],
  operations_admin: ['manage_properties', 'manage_partners', 'manage_careers', 'manage_bookings', 'view_reports', 'view_bookings', 'view_customers', 'view_audit_logs', 'view_partner_kyc'],
  support_admin: ['manage_support', 'view_bookings', 'view_customers', 'view_reports'],
  data_protection_officer: ['view_account_deletion_requests', 'approve_account_data_retention'],
};

export const hasAdminPermission = (adminRole: string | undefined, permission: AdminPermission) =>
  Boolean(adminRole && ADMIN_ROLE_PERMISSIONS[adminRole]?.includes(permission));

export const hasAnyAdminPermission = (adminRole: string | undefined, permissions: AdminPermission[]) =>
  permissions.some((permission) => hasAdminPermission(adminRole, permission));

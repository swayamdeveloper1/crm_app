export type Contact = {
  id: string;
  accountId: string;
  accountName: string;
  accountCode: string;
  fullName: string;
  designation: string | null;
  department: string | null;
  email: string | null;
  mobile: string | null;
  whatsappNumber: string | null;
  buyingRole: string | null;
  isPrimary: boolean;
  notes: string | null;
  isActive: boolean;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
  deactivatedAt: string | null;
};

export type ContactMatch = {
  id?: string;
  fullName?: string;
  accountId?: string;
  accountName?: string;
  matchedOn: string[];
  hidden: boolean;
};

export type AccountOption = { id: string; displayName: string; accountCode: string; isActive: boolean };

export const BUYING_ROLES = [
  { value: 'DECISION_MAKER', label: 'Decision maker' },
  { value: 'APPROVER', label: 'Approver' },
  { value: 'INFLUENCER', label: 'Influencer' },
  { value: 'END_USER', label: 'End user' }
];

export const EMPTY_CONTACT = {
  accountId: '',
  fullName: '',
  designation: '',
  department: '',
  email: '',
  mobile: '',
  whatsappNumber: '',
  buyingRole: '',
  isPrimary: false,
  notes: ''
};

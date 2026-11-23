export type Project = {
  id: string;
  projectCode: string;
  accountId: string;
  accountName: string;
  accountCode: string;
  name: string;
  description: string | null;
  projectType: string | null;
  status: string;
  siteAddress: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  countryCode: string | null;
  startDate: string | null;
  expectedEndDate: string | null;
  actualEndDate: string | null;
  primaryContactId: string | null;
  contactName: string | null;
  ownerUserId: string;
  ownerName: string;
  teamId: string | null;
  teamName: string | null;
  isActive: boolean;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
  deactivatedAt: string | null;
};

export type ProjectMatch = { id: string; projectCode: string; name: string };
export type AccountChoice = { id: string; displayName: string; accountCode: string };
export type ContactChoice = { id: string; fullName: string; designation?: string | null };
export type OwnerChoice = { id: string; name: string; teamName: string | null };

export const PROJECT_STATUSES = ['PLANNED', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'];

export const EMPTY_PROJECT = {
  name: '',
  accountId: '',
  accountLabel: '',
  primaryContactId: '',
  contactLabel: '',
  projectType: '',
  description: '',
  siteAddress: '',
  city: '',
  state: '',
  postalCode: '',
  countryCode: '',
  ownerUserId: '',
  startDate: '',
  expectedEndDate: '',
  actualEndDate: ''
};

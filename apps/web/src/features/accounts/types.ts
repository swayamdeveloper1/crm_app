export type Account = {
  id: string;
  accountCode: string;
  legalName: string;
  displayName: string;
  accountType: string | null;
  accountTypeId: string | null;
  industry: string | null;
  industryId: string | null;
  lifecycleStatus: string;
  website: string | null;
  primaryEmail: string | null;
  primaryPhone: string | null;
  alternatePhone: string | null;
  gstNumber: string | null;
  billingLine1: string | null;
  billingLine2: string | null;
  shippingLine1: string | null;
  shippingLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  countryCode: string | null;
  ownerUserId: string;
  ownerName: string;
  teamId: string | null;
  teamName: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  deactivatedAt: string | null;
  channels?: Array<{ channelType: 'EMAIL' | 'PHONE'; contactName?: string | null; value: string }>;
};

export type AccountMatch = {
  id?: string;
  accountCode?: string;
  displayName?: string;
  matchedOn: string[];
  hidden: boolean;
};

export type OwnerChoice = { id: string; name: string; teamId: string | null; teamName: string | null };

export const EMPTY_ACCOUNT = {
  legalName: '',
  displayName: '',
  accountType: '',
  accountTypeId: '',
  industry: '',
  industryId: '',
  website: '',
  gstNumber: '',
  primaryEmail: '',
  primaryPhone: '',
  alternatePhone: '',
  billingLine1: '',
  billingLine2: '',
  shippingLine1: '',
  shippingLine2: '',
  city: '',
  state: '',
  postalCode: '',
  countryCode: '',
  notes: '',
  ownerUserId: ''
};

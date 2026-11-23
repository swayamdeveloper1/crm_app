export const ENQUIRY_STATUSES = ['NEW', 'ASSIGNED', 'CONTACTED', 'QUALIFIED', 'NOT_QUALIFIED', 'CONVERTED', 'CLOSED'] as const;
export const ENQUIRY_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH'] as const;

export const NEXT_STATUS: Record<string, string[]> = {
  NEW: ['ASSIGNED', 'CONTACTED', 'NOT_QUALIFIED', 'CLOSED'],
  ASSIGNED: ['CONTACTED', 'NOT_QUALIFIED', 'CLOSED'],
  CONTACTED: ['QUALIFIED', 'NOT_QUALIFIED', 'CLOSED'],
  QUALIFIED: ['CLOSED'],
  NOT_QUALIFIED: [],
  CONVERTED: [],
  CLOSED: []
};

export type Reference = { id: string; code: string; label: string };
export type OwnerChoice = { id: string; name: string };
export type AccountChoice = { id: string; accountCode: string; displayName: string };
export type ContactChoice = { id: string; fullName: string };
export type ProjectChoice = { id: string; projectCode: string; name: string };
export type EnquiryMatch = { id: string; enquiryNo: string; title: string };

export type Enquiry = {
  id: string;
  enquiryNo: string;
  accountId: string;
  accountName: string;
  accountCode: string;
  contactId: string | null;
  contactName: string | null;
  projectId: string | null;
  projectName: string | null;
  projectCode: string | null;
  sourceId: string;
  sourceLabel: string;
  categoryId: string;
  categoryLabel: string;
  title: string;
  requirement: string;
  productInterest: string | null;
  priority: string;
  ownerUserId: string;
  ownerName: string;
  teamName: string | null;
  receivedDate: string;
  requestedResponseDate: string | null;
  nextFollowUpAt: string | null;
  nextActionWaivedReason: string | null;
  status: string;
  closeReasonId: string | null;
  closeReasonLabel: string | null;
  convertedAt: string | null;
  opportunityId: string | null;
  expectedValue: string | null;
  currencyCode: string | null;
};

export const EMPTY_ENQUIRY = {
  title: '',
  accountId: '',
  accountLabel: '',
  contactId: '',
  contactLabel: '',
  projectId: '',
  projectLabel: '',
  sourceId: '',
  categoryId: '',
  requirement: '',
  productInterest: '',
  priority: 'MEDIUM',
  ownerUserId: '',
  receivedDate: new Date().toISOString().slice(0, 10),
  requestedResponseDate: '',
  nextFollowUpAt: '',
  nextActionWaivedReason: '',
  expectedValue: '',
  duplicateOverrideReason: ''
};

export type FieldType = 'text' | 'number' | 'money' | 'date' | 'datetime' | 'percent' | 'status';

export type ReportField = {
  id: string;
  label: string;
  type: FieldType;
  aggregations?: Array<'count' | 'sum' | 'avg' | 'min' | 'max'>;
};

export type ReportFilterDef = {
  id: string;
  label: string;
  type: 'date' | 'select' | 'account' | 'user' | 'text';
  options?: Array<{ value: string; label: string }>;
};

export type ReportTemplate = {
  id: string;
  category: string;
  name: string;
  description: string;
  permission: string;
  definition: string;
  fields: ReportField[];
  defaultColumns: string[];
  filters: ReportFilterDef[];
  groupBy: Array<{ id: string; label: string }>;
  defaultSort: { field: string; direction: 'asc' | 'desc' };
};

const OPP_STATUS = [
  { value: 'OPEN', label: 'Open' },
  { value: 'WON', label: 'Won' },
  { value: 'LOST', label: 'Lost' }
];

const ENQUIRY_STATUS = [
  { value: 'NEW', label: 'New' },
  { value: 'ASSIGNED', label: 'Assigned' },
  { value: 'CONTACTED', label: 'Contacted' },
  { value: 'QUALIFIED', label: 'Qualified' },
  { value: 'CONVERTED', label: 'Converted' },
  { value: 'LOST', label: 'Lost' },
  { value: 'CLOSED', label: 'Closed' }
];

const QUOTE_STATUS = [
  { value: 'DRAFT', label: 'Draft' },
  { value: 'SUBMITTED', label: 'Submitted' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'ACCEPTED', label: 'Accepted' },
  { value: 'DECLINED', label: 'Declined' },
  { value: 'EXPIRED', label: 'Expired' }
];

export const SALES_BOOKED_NOTE =
  'Sales booked are won opportunities. The amount is the opportunity expected value in the organization currency. Quotation totals, open pipeline value, and payments are not counted as sales.';

export const REPORT_TEMPLATES: ReportTemplate[] = [
  {
    id: 'sales_booked',
    category: 'Sales Performance',
    name: 'Monthly Sales Report',
    description: 'Won opportunities in the selected period, with sales booked amounts.',
    permission: 'opportunities.read',
    definition: SALES_BOOKED_NOTE,
    fields: [
      { id: 'opportunityNo', label: 'Opportunity ID', type: 'text' },
      { id: 'title', label: 'Opportunity', type: 'text' },
      { id: 'accountName', label: 'Account', type: 'text' },
      { id: 'ownerName', label: 'Sales owner', type: 'text' },
      { id: 'amount', label: 'Sales booked', type: 'money', aggregations: ['sum', 'avg', 'min', 'max', 'count'] },
      { id: 'currencyCode', label: 'Currency', type: 'text' },
      { id: 'closedAt', label: 'Closed date', type: 'datetime' },
      { id: 'stageLabel', label: 'Stage', type: 'text' }
    ],
    defaultColumns: ['opportunityNo', 'title', 'accountName', 'ownerName', 'amount', 'closedAt'],
    filters: [
      { id: 'from', label: 'Start date', type: 'date' },
      { id: 'to', label: 'End date', type: 'date' },
      { id: 'accountId', label: 'Account', type: 'account' },
      { id: 'ownerId', label: 'Sales owner', type: 'user' }
    ],
    groupBy: [
      { id: 'month', label: 'Month' },
      { id: 'ownerName', label: 'Employee' },
      { id: 'accountName', label: 'Account' }
    ],
    defaultSort: { field: 'closedAt', direction: 'desc' }
  },
  {
    id: 'opportunity_pipeline',
    category: 'Sales Opportunities',
    name: 'Opportunity Pipeline Report',
    description: 'Open opportunities by stage, owner and expected value.',
    permission: 'opportunities.read',
    definition: 'Open opportunity expected value is pipeline potential, not realized sales.',
    fields: [
      { id: 'opportunityNo', label: 'Opportunity ID', type: 'text' },
      { id: 'title', label: 'Opportunity', type: 'text' },
      { id: 'accountName', label: 'Account', type: 'text' },
      { id: 'ownerName', label: 'Sales owner', type: 'text' },
      { id: 'stageLabel', label: 'Stage', type: 'status' },
      { id: 'status', label: 'Status', type: 'status' },
      { id: 'expectedValue', label: 'Expected value', type: 'money', aggregations: ['sum', 'avg', 'count'] },
      { id: 'probability', label: 'Probability %', type: 'percent' },
      { id: 'expectedCloseDate', label: 'Expected close', type: 'date' },
      { id: 'createdAt', label: 'Created', type: 'datetime' }
    ],
    defaultColumns: ['opportunityNo', 'title', 'accountName', 'stageLabel', 'expectedValue', 'ownerName', 'expectedCloseDate'],
    filters: [
      { id: 'from', label: 'Created from', type: 'date' },
      { id: 'to', label: 'Created to', type: 'date' },
      { id: 'status', label: 'Status', type: 'select', options: OPP_STATUS },
      { id: 'accountId', label: 'Account', type: 'account' },
      { id: 'ownerId', label: 'Sales owner', type: 'user' }
    ],
    groupBy: [
      { id: 'stageLabel', label: 'Opportunity stage' },
      { id: 'ownerName', label: 'Employee' },
      { id: 'status', label: 'Status' },
      { id: 'month', label: 'Month created' }
    ],
    defaultSort: { field: 'expectedCloseDate', direction: 'asc' }
  },
  {
    id: 'won_lost',
    category: 'Sales Opportunities',
    name: 'Won and Lost Opportunities',
    description: 'Closed opportunities with expected value and closure details.',
    permission: 'opportunities.read',
    definition: 'Won amounts use opportunity expected value. Lost amounts are lost potential, not cash outflow.',
    fields: [
      { id: 'opportunityNo', label: 'Opportunity ID', type: 'text' },
      { id: 'title', label: 'Opportunity', type: 'text' },
      { id: 'accountName', label: 'Account', type: 'text' },
      { id: 'ownerName', label: 'Sales owner', type: 'text' },
      { id: 'status', label: 'Result', type: 'status' },
      { id: 'expectedValue', label: 'Expected value', type: 'money', aggregations: ['sum', 'avg', 'count'] },
      { id: 'lossReason', label: 'Loss reason', type: 'text' },
      { id: 'competitorName', label: 'Competitor', type: 'text' },
      { id: 'closedAt', label: 'Closed date', type: 'datetime' }
    ],
    defaultColumns: ['opportunityNo', 'title', 'accountName', 'status', 'expectedValue', 'ownerName', 'closedAt'],
    filters: [
      { id: 'from', label: 'Closed from', type: 'date' },
      { id: 'to', label: 'Closed to', type: 'date' },
      { id: 'status', label: 'Result', type: 'select', options: [
        { value: 'WON', label: 'Won' },
        { value: 'LOST', label: 'Lost' }
      ] },
      { id: 'accountId', label: 'Account', type: 'account' },
      { id: 'ownerId', label: 'Sales owner', type: 'user' }
    ],
    groupBy: [
      { id: 'status', label: 'Result' },
      { id: 'ownerName', label: 'Employee' },
      { id: 'month', label: 'Month closed' },
      { id: 'lossReason', label: 'Loss reason' }
    ],
    defaultSort: { field: 'closedAt', direction: 'desc' }
  },
  {
    id: 'enquiries',
    category: 'Enquiries',
    name: 'Enquiry Conversion Report',
    description: 'Enquiries received in the period with status and source.',
    permission: 'enquiries.read',
    definition: 'Converted means an opportunity was created. It is not a won sale.',
    fields: [
      { id: 'enquiryNo', label: 'Enquiry ID', type: 'text' },
      { id: 'title', label: 'Title', type: 'text' },
      { id: 'accountName', label: 'Account', type: 'text' },
      { id: 'ownerName', label: 'Owner', type: 'text' },
      { id: 'status', label: 'Status', type: 'status' },
      { id: 'source', label: 'Source', type: 'text' },
      { id: 'category', label: 'Category', type: 'text' },
      { id: 'priority', label: 'Priority', type: 'text' },
      { id: 'expectedValue', label: 'Expected value', type: 'money', aggregations: ['sum', 'avg', 'count'] },
      { id: 'receivedDate', label: 'Received', type: 'date' }
    ],
    defaultColumns: ['enquiryNo', 'title', 'accountName', 'status', 'source', 'ownerName', 'receivedDate'],
    filters: [
      { id: 'from', label: 'Received from', type: 'date' },
      { id: 'to', label: 'Received to', type: 'date' },
      { id: 'status', label: 'Status', type: 'select', options: ENQUIRY_STATUS },
      { id: 'accountId', label: 'Account', type: 'account' },
      { id: 'ownerId', label: 'Owner', type: 'user' }
    ],
    groupBy: [
      { id: 'status', label: 'Status' },
      { id: 'source', label: 'Source' },
      { id: 'ownerName', label: 'Employee' },
      { id: 'month', label: 'Month received' }
    ],
    defaultSort: { field: 'receivedDate', direction: 'desc' }
  },
  {
    id: 'quotations',
    category: 'Quotations',
    name: 'Quotation Approval Report',
    description: 'Quotations with commercial totals by approval status.',
    permission: 'quotations.read',
    definition: 'Quotation value is commercial document value. It is not sales booked unless a related opportunity is won.',
    fields: [
      { id: 'quotationNo', label: 'Quotation ID', type: 'text' },
      { id: 'accountName', label: 'Account', type: 'text' },
      { id: 'opportunityNo', label: 'Opportunity ID', type: 'text' },
      { id: 'status', label: 'Status', type: 'status' },
      { id: 'grandTotal', label: 'Quotation value', type: 'money', aggregations: ['sum', 'avg', 'count'] },
      { id: 'ownerName', label: 'Owner', type: 'text' },
      { id: 'quoteDate', label: 'Quote date', type: 'date' },
      { id: 'revision', label: 'Revision', type: 'number' }
    ],
    defaultColumns: ['quotationNo', 'accountName', 'status', 'grandTotal', 'ownerName', 'quoteDate'],
    filters: [
      { id: 'from', label: 'Quote from', type: 'date' },
      { id: 'to', label: 'Quote to', type: 'date' },
      { id: 'status', label: 'Status', type: 'select', options: QUOTE_STATUS },
      { id: 'accountId', label: 'Account', type: 'account' },
      { id: 'ownerId', label: 'Owner', type: 'user' }
    ],
    groupBy: [
      { id: 'status', label: 'Status' },
      { id: 'ownerName', label: 'Employee' },
      { id: 'month', label: 'Month' }
    ],
    defaultSort: { field: 'quoteDate', direction: 'desc' }
  },
  {
    id: 'tasks_followups',
    category: 'Follow-ups and Tasks',
    name: 'Task and Follow-up Report',
    description: 'Tasks and follow-ups with due dates and completion status.',
    permission: 'tasks.read',
    definition: 'Overdue means open or in-progress tasks past their due time.',
    fields: [
      { id: 'title', label: 'Task', type: 'text' },
      { id: 'status', label: 'Status', type: 'status' },
      { id: 'source', label: 'Type', type: 'text' },
      { id: 'assigneeName', label: 'Assignee', type: 'text' },
      { id: 'accountName', label: 'Account', type: 'text' },
      { id: 'dueAt', label: 'Due', type: 'datetime' },
      { id: 'completedAt', label: 'Completed', type: 'datetime' },
      { id: 'priority', label: 'Priority', type: 'text' }
    ],
    defaultColumns: ['title', 'status', 'source', 'assigneeName', 'accountName', 'dueAt'],
    filters: [
      { id: 'from', label: 'Due from', type: 'date' },
      { id: 'to', label: 'Due to', type: 'date' },
      { id: 'status', label: 'Status', type: 'select', options: [
        { value: 'OPEN', label: 'Open' },
        { value: 'IN_PROGRESS', label: 'In progress' },
        { value: 'COMPLETED', label: 'Completed' },
        { value: 'CANCELLED', label: 'Cancelled' }
      ] },
      { id: 'ownerId', label: 'Assignee', type: 'user' },
      { id: 'accountId', label: 'Account', type: 'account' }
    ],
    groupBy: [
      { id: 'status', label: 'Status' },
      { id: 'assigneeName', label: 'Employee' },
      { id: 'source', label: 'Type' }
    ],
    defaultSort: { field: 'dueAt', direction: 'asc' }
  },
  {
    id: 'visits_activities',
    category: 'Visits',
    name: 'Visit and Activity Report',
    description: 'Completed visits and logged activities.',
    permission: 'visits.read',
    definition: 'Visit counts use completed visits. Activity rows are logged CRM activities.',
    fields: [
      { id: 'kind', label: 'Record type', type: 'text' },
      { id: 'subject', label: 'Subject', type: 'text' },
      { id: 'accountName', label: 'Account', type: 'text' },
      { id: 'ownerName', label: 'Employee', type: 'text' },
      { id: 'occurredAt', label: 'When', type: 'datetime' },
      { id: 'outcome', label: 'Outcome', type: 'text' }
    ],
    defaultColumns: ['kind', 'subject', 'accountName', 'ownerName', 'occurredAt'],
    filters: [
      { id: 'from', label: 'From', type: 'date' },
      { id: 'to', label: 'To', type: 'date' },
      { id: 'accountId', label: 'Account', type: 'account' },
      { id: 'ownerId', label: 'Employee', type: 'user' }
    ],
    groupBy: [
      { id: 'kind', label: 'Record type' },
      { id: 'ownerName', label: 'Employee' },
      { id: 'month', label: 'Month' }
    ],
    defaultSort: { field: 'occurredAt', direction: 'desc' }
  },
  {
    id: 'complaints',
    category: 'Complaints and Service Requests',
    name: 'Complaint Performance Report',
    description: 'Service requests with status, priority and assignee.',
    permission: 'complaints.read',
    definition: 'Uses complaint records you are allowed to see. SLA figures remain on the analysis dashboard service section when available.',
    fields: [
      { id: 'complaintNo', label: 'Complaint ID', type: 'text' },
      { id: 'subject', label: 'Subject', type: 'text' },
      { id: 'accountName', label: 'Account', type: 'text' },
      { id: 'status', label: 'Status', type: 'status' },
      { id: 'priority', label: 'Priority', type: 'text' },
      { id: 'assigneeName', label: 'Assignee', type: 'text' },
      { id: 'createdAt', label: 'Created', type: 'datetime' },
      { id: 'resolvedAt', label: 'Resolved', type: 'datetime' }
    ],
    defaultColumns: ['complaintNo', 'subject', 'accountName', 'status', 'priority', 'assigneeName', 'createdAt'],
    filters: [
      { id: 'from', label: 'Created from', type: 'date' },
      { id: 'to', label: 'Created to', type: 'date' },
      { id: 'status', label: 'Status', type: 'select', options: [
        { value: 'ASSIGNED', label: 'Assigned' },
        { value: 'IN_PROGRESS', label: 'In progress' },
        { value: 'WAITING', label: 'Waiting' },
        { value: 'RESOLVED', label: 'Resolved' },
        { value: 'CLOSURE_REQUESTED', label: 'Closure requested' },
        { value: 'CLOSED', label: 'Closed' }
      ] },
      { id: 'accountId', label: 'Account', type: 'account' },
      { id: 'ownerId', label: 'Assignee', type: 'user' }
    ],
    groupBy: [
      { id: 'status', label: 'Status' },
      { id: 'priority', label: 'Priority' },
      { id: 'assigneeName', label: 'Employee' }
    ],
    defaultSort: { field: 'createdAt', direction: 'desc' }
  },
  {
    id: 'employee_performance',
    category: 'Employee Performance',
    name: 'Employee Performance Report',
    description: 'Enquiries, opportunities and sales booked by sales owner.',
    permission: 'opportunities.read',
    definition: `${SALES_BOOKED_NOTE} Conversion is won opportunities divided by closed opportunities in the period.`,
    fields: [
      { id: 'ownerName', label: 'Employee', type: 'text' },
      { id: 'enquiries', label: 'Enquiries handled', type: 'number', aggregations: ['sum'] },
      { id: 'opportunitiesCreated', label: 'Opportunities created', type: 'number', aggregations: ['sum'] },
      { id: 'won', label: 'Won', type: 'number', aggregations: ['sum'] },
      { id: 'lost', label: 'Lost', type: 'number', aggregations: ['sum'] },
      { id: 'salesBooked', label: 'Sales booked', type: 'money', aggregations: ['sum'] },
      { id: 'conversionRate', label: 'Conversion %', type: 'percent' },
      { id: 'openPipeline', label: 'Open pipeline value', type: 'money', aggregations: ['sum'] }
    ],
    defaultColumns: ['ownerName', 'enquiries', 'opportunitiesCreated', 'won', 'salesBooked', 'conversionRate', 'openPipeline'],
    filters: [
      { id: 'from', label: 'Start date', type: 'date' },
      { id: 'to', label: 'End date', type: 'date' },
      { id: 'ownerId', label: 'Employee', type: 'user' }
    ],
    groupBy: [],
    defaultSort: { field: 'salesBooked', direction: 'desc' }
  },
  {
    id: 'accounts',
    category: 'Accounts',
    name: 'Account Performance Report',
    description: 'Accounts with owner, city and lifecycle details.',
    permission: 'accounts.read',
    definition: 'Lists accounts in your access scope. Open opportunity value is pipeline potential.',
    fields: [
      { id: 'accountCode', label: 'Account ID', type: 'text' },
      { id: 'displayName', label: 'Account', type: 'text' },
      { id: 'ownerName', label: 'Owner', type: 'text' },
      { id: 'city', label: 'City', type: 'text' },
      { id: 'state', label: 'State', type: 'text' },
      { id: 'lifecycleStatus', label: 'Lifecycle', type: 'status' },
      { id: 'openOpportunities', label: 'Open opportunities', type: 'number', aggregations: ['sum'] },
      { id: 'pipelineValue', label: 'Open pipeline value', type: 'money', aggregations: ['sum'] },
      { id: 'createdAt', label: 'Created', type: 'datetime' }
    ],
    defaultColumns: ['accountCode', 'displayName', 'ownerName', 'city', 'lifecycleStatus', 'openOpportunities', 'pipelineValue'],
    filters: [
      { id: 'from', label: 'Created from', type: 'date' },
      { id: 'to', label: 'Created to', type: 'date' },
      { id: 'ownerId', label: 'Owner', type: 'user' },
      { id: 'text', label: 'City or state contains', type: 'text' }
    ],
    groupBy: [
      { id: 'ownerName', label: 'Employee' },
      { id: 'city', label: 'City' },
      { id: 'lifecycleStatus', label: 'Lifecycle' }
    ],
    defaultSort: { field: 'displayName', direction: 'asc' }
  }
];

export function getTemplate(id: string) {
  return REPORT_TEMPLATES.find((template) => template.id === id);
}

export function catalogForPermissions(permissions: string[]) {
  return REPORT_TEMPLATES.filter((template) => permissions.includes(template.permission));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONEY_RE = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;
const CODE_RE = /^[A-Z0-9_-]{2,40}$/;

function objectOf(body: unknown): Record<string, unknown> {
  return typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
}

export function optionalUuid(source: Record<string, unknown>, key: string): string | null {
  const raw = source[key];
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  return String(raw).trim();
}

export function validateOpportunityPayload(body: unknown): { isValid: boolean; errors: Record<string, string>; value?: Record<string, unknown> } {
  const source = objectOf(body);
  const errors: Record<string, string> = {};
  const accountId = String(source.accountId ?? '').trim();
  const title = String(source.title ?? '').trim().replace(/\s+/g, ' ');
  if (!UUID_RE.test(accountId)) errors.accountId = 'Choose an account';
  if (title.length < 2 || title.length > 200) errors.title = 'Enter the opportunity title';
  const contactId = optionalUuid(source, 'contactId');
  const projectId = optionalUuid(source, 'projectId');
  const enquiryId = optionalUuid(source, 'enquiryId');
  const ownerUserId = optionalUuid(source, 'ownerUserId');
  for (const [key, value] of Object.entries({ contactId, projectId, enquiryId, ownerUserId })) {
    if (value && !UUID_RE.test(value)) errors[key] = 'Choose a valid record';
  }
  const description = source.description == null || String(source.description).trim() === '' ? null : String(source.description).trim();
  if (description && description.length > 4000) errors.description = 'Description is too long';
  const productInterest = source.productInterest == null || String(source.productInterest).trim() === '' ? null : String(source.productInterest).trim();
  const money = source.expectedValue == null || String(source.expectedValue).trim() === '' ? null : String(source.expectedValue).trim();
  if (money && !MONEY_RE.test(money)) errors.expectedValue = 'Expected value must be a non-negative amount';
  const probability = Number(source.probability ?? 10);
  if (!Number.isInteger(probability) || probability < 0 || probability > 100) errors.probability = 'Probability must be a whole number from 0 to 100';
  const closeDate = source.expectedCloseDate == null || String(source.expectedCloseDate).trim() === '' ? null : String(source.expectedCloseDate).trim();
  if (closeDate && !DATE_RE.test(closeDate)) errors.expectedCloseDate = 'Expected close date is not valid';
  const follow = source.nextFollowUpAt == null || String(source.nextFollowUpAt).trim() === '' ? null : new Date(String(source.nextFollowUpAt));
  const waiver = source.nextActionWaivedReason == null || String(source.nextActionWaivedReason).trim() === '' ? null : String(source.nextActionWaivedReason).trim();
  if (follow && Number.isNaN(follow.getTime())) errors.nextFollowUpAt = 'Next follow-up is not a valid date';
  if (waiver && (waiver.length < 8 || waiver.length > 300)) errors.nextActionWaivedReason = 'Explain why no next follow-up is needed';
  if (!follow && !waiver) errors.nextFollowUpAt = 'Set a next follow-up or explain why none is needed';
  if (Object.keys(errors).length > 0) return { isValid: false, errors };
  return {
    isValid: true, errors: {}, value: {
      accountId, contactId, projectId, enquiryId, ownerUserId, title, titleKey: title.toLowerCase(), description, productInterest,
      expectedValue: money, probability, expectedCloseDate: closeDate,
      nextFollowUpAt: follow ? follow.toISOString() : null, nextActionWaivedReason: waiver
    }
  };
}

export function validateActivityPayload(body: unknown): { isValid: boolean; errors: Record<string, string>; value?: Record<string, unknown> } {
  const source = objectOf(body);
  const errors: Record<string, string> = {};
  const activityTypeId = String(source.activityTypeId ?? '').trim();
  const accountId = String(source.accountId ?? '').trim();
  const subject = String(source.subject ?? '').trim().replace(/\s+/g, ' ');
  const occurred = new Date(String(source.occurredAt ?? ''));
  if (!UUID_RE.test(activityTypeId)) errors.activityTypeId = 'Choose an activity type';
  if (!UUID_RE.test(accountId)) errors.accountId = 'Choose an account';
  if (subject.length < 2 || subject.length > 200) errors.subject = 'Enter a subject';
  if (Number.isNaN(occurred.getTime())) errors.occurredAt = 'Enter the date and time';
  const links = ['contactId', 'projectId', 'enquiryId', 'opportunityId', 'complaintId'] as const;
  const value: Record<string, unknown> = { activityTypeId, accountId, subject, occurredAt: occurred.toISOString() };
  for (const key of links) {
    const id = optionalUuid(source, key);
    if (id && !UUID_RE.test(id)) errors[key] = 'Choose a valid record';
    value[key] = id && UUID_RE.test(id) ? id : null;
  }
  const description = source.description == null ? null : String(source.description).trim();
  const outcome = source.outcome == null ? null : String(source.outcome).trim();
  if (description && description.length > 4000) errors.description = 'Notes are too long';
  if (outcome && outcome.length > 2000) errors.outcome = 'Outcome is too long';
  value.description = description || null;
  value.outcome = outcome || null;
  if (Object.keys(errors).length > 0) return { isValid: false, errors };
  return { isValid: true, errors, value };
}

export function validateTaskPayload(body: unknown): { isValid: boolean; errors: Record<string, string>; value?: Record<string, unknown> } {
  const source = objectOf(body);
  const errors: Record<string, string> = {};
  const title = String(source.title ?? '').trim().replace(/\s+/g, ' ');
  const accountId = String(source.accountId ?? '').trim();
  const priorityId = String(source.priorityId ?? '').trim();
  const due = new Date(String(source.dueAt ?? ''));
  if (title.length < 2 || title.length > 200) errors.title = 'Enter the task title';
  if (!UUID_RE.test(accountId)) errors.accountId = 'Choose an account';
  if (!UUID_RE.test(priorityId)) errors.priorityId = 'Choose a priority';
  if (Number.isNaN(due.getTime())) errors.dueAt = 'Enter a due date';
  const assigneeUserId = optionalUuid(source, 'assigneeUserId');
  if (assigneeUserId && !UUID_RE.test(assigneeUserId)) errors.assigneeUserId = 'Choose a valid assignee';
  const reminder = source.reminderAt == null || String(source.reminderAt).trim() === '' ? null : new Date(String(source.reminderAt));
  if (reminder && Number.isNaN(reminder.getTime())) errors.reminderAt = 'Reminder is not a valid date';
  const value: Record<string, unknown> = {
    title, accountId, priorityId, dueAt: due.toISOString(), assigneeUserId: assigneeUserId && UUID_RE.test(assigneeUserId) ? assigneeUserId : null,
    description: source.description == null || String(source.description).trim() === '' ? null : String(source.description).trim(),
    reminderAt: reminder ? reminder.toISOString() : null
  };
  for (const key of ['contactId', 'projectId', 'enquiryId', 'opportunityId', 'complaintId'] as const) {
    const id = optionalUuid(source, key);
    if (id && !UUID_RE.test(id)) errors[key] = 'Choose a valid record';
    value[key] = id && UUID_RE.test(id) ? id : null;
  }
  if (value.description && String(value.description).length > 4000) errors.description = 'Description is too long';
  if (Object.keys(errors).length > 0) return { isValid: false, errors };
  return { isValid: true, errors, value };
}

export function validateQuotationPayload(body: unknown): { isValid: boolean; errors: Record<string, string>; value?: Record<string, unknown> } {
  const source = objectOf(body);
  const errors: Record<string, string> = {};
  const opportunityId = String(source.opportunityId ?? '').trim();
  const accountId = String(source.accountId ?? '').trim();
  const quoteDate = String(source.quoteDate ?? '').trim();
  if (!UUID_RE.test(opportunityId)) errors.opportunityId = 'Choose an opportunity';
  if (!UUID_RE.test(accountId)) errors.accountId = 'Choose an account';
  if (!DATE_RE.test(quoteDate)) errors.quoteDate = 'Enter the quote date';
  const validUntil = source.validUntil == null || String(source.validUntil).trim() === '' ? null : String(source.validUntil).trim();
  if (validUntil && !DATE_RE.test(validUntil)) errors.validUntil = 'Validity date is not valid';
  if (validUntil && quoteDate && validUntil < quoteDate) errors.validUntil = 'Validity date cannot be earlier than the quote date';
  const termsId = optionalUuid(source, 'termsId');
  const contactId = optionalUuid(source, 'contactId');
  const projectId = optionalUuid(source, 'projectId');
  for (const [key, value] of Object.entries({ termsId, contactId, projectId })) {
    if (value && !UUID_RE.test(value)) errors[key] = 'Choose a valid record';
  }
  const linesIn = Array.isArray(source.lines) ? source.lines : [];
  if (linesIn.length < 1 || linesIn.length > 100) errors.lines = 'Add at least one line';
  const lines = linesIn.map((line) => {
    const row = objectOf(line);
    const productId = String(row.productId ?? '').trim();
    const quantity = String(row.quantity ?? '').trim();
    const rate = String(row.rate ?? '').trim();
    const discountPct = row.discountPct == null || String(row.discountPct).trim() === '' ? '0' : String(row.discountPct).trim();
    if (!UUID_RE.test(productId)) errors.lines = 'Choose a product on every line';
    if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/.test(quantity) || Number(quantity) <= 0) errors.lines = 'Quantity must be greater than zero';
    if (!MONEY_RE.test(rate)) errors.lines = 'Rate must be a non-negative amount';
    if (!/^(?:100(?:\.0{1,2})?|\d{1,2}(?:\.\d{1,2})?)$/.test(discountPct)) errors.lines = 'Discount must be from 0 to 100';
    return {
      productId,
      description: String(row.description ?? '').trim().slice(0, 400),
      quantity,
      rate,
      discountPct
    };
  });
  if (Object.keys(errors).length > 0) return { isValid: false, errors };
  return { isValid: true, errors, value: { opportunityId, accountId, contactId, projectId, quoteDate, validUntil, termsId, lines } };
}

export function validateComplaintPayload(body: unknown): { isValid: boolean; errors: Record<string, string>; value?: Record<string, unknown> } {
  const source = objectOf(body);
  const errors: Record<string, string> = {};
  const accountId = String(source.accountId ?? '').trim();
  const categoryId = String(source.categoryId ?? '').trim();
  const priorityId = String(source.priorityId ?? '').trim();
  const subject = String(source.subject ?? '').trim().replace(/\s+/g, ' ');
  const description = String(source.description ?? '').trim();
  const receivedDate = String(source.receivedDate ?? '').trim();
  if (!UUID_RE.test(accountId)) errors.accountId = 'Choose an account';
  if (!UUID_RE.test(categoryId)) errors.categoryId = 'Choose a category';
  if (!UUID_RE.test(priorityId)) errors.priorityId = 'Choose a priority';
  if (subject.length < 2 || subject.length > 200) errors.subject = 'Enter the subject';
  if (description.length < 2 || description.length > 4000) errors.description = 'Enter the description';
  if (!DATE_RE.test(receivedDate)) errors.receivedDate = 'Enter the received date';
  const contactId = optionalUuid(source, 'contactId');
  const projectId = optionalUuid(source, 'projectId');
  const assigneeUserId = optionalUuid(source, 'assigneeUserId');
  for (const [key, value] of Object.entries({ contactId, projectId, assigneeUserId })) {
    if (value && !UUID_RE.test(value)) errors[key] = 'Choose a valid record';
  }
  const impact = source.impact == null || String(source.impact).trim() === '' ? null : String(source.impact).trim();
  if (impact && impact.length > 2000) errors.impact = 'Impact is too long';
  if (Object.keys(errors).length > 0) return { isValid: false, errors };
  return { isValid: true, errors, value: { accountId, categoryId, priorityId, subject, description, receivedDate, contactId, projectId, assigneeUserId, impact } };
}

export function validateProductPayload(body: unknown): { isValid: boolean; errors: Record<string, string>; value?: Record<string, unknown> } {
  const source = objectOf(body);
  const errors: Record<string, string> = {};
  const code = String(source.code ?? '').trim().toUpperCase();
  const name = String(source.name ?? '').trim().replace(/\s+/g, ' ');
  const categoryId = String(source.categoryId ?? '').trim();
  const unitId = String(source.unitId ?? '').trim();
  const taxCategoryId = String(source.taxCategoryId ?? '').trim();
  const defaultPrice = String(source.defaultPrice ?? '').trim();
  if (!CODE_RE.test(code)) errors.code = 'Enter a code using letters, numbers, hyphens, and underscores';
  if (name.length < 2 || name.length > 200) errors.name = 'Enter the product name';
  if (!UUID_RE.test(categoryId)) errors.categoryId = 'Choose a category';
  if (!UUID_RE.test(unitId)) errors.unitId = 'Choose a unit';
  if (!UUID_RE.test(taxCategoryId)) errors.taxCategoryId = 'Choose a tax category';
  if (!MONEY_RE.test(defaultPrice)) errors.defaultPrice = 'Enter a non-negative price';
  if (Object.keys(errors).length > 0) return { isValid: false, errors };
  return {
    isValid: true, errors, value: {
      code, name, categoryId, unitId, taxCategoryId, defaultPrice,
      description: source.description == null || String(source.description).trim() === '' ? null : String(source.description).trim(),
      isActive: source.isActive !== false
    }
  };
}

export function validateMasterUpdate(body: unknown): { isValid: boolean; errors: Record<string, string>; value?: { label: string; isActive: boolean; categoryId: string | null } } {
  const source = objectOf(body);
  const errors: Record<string, string> = {};
  const label = String(source.label ?? '').trim().replace(/\s+/g, ' ');
  if (label.length < 2 || label.length > 80) errors.label = 'Enter a name';
  const categoryId = optionalUuid(source, 'categoryId');
  if (categoryId && !UUID_RE.test(categoryId)) errors.categoryId = 'Choose a valid category';
  if (Object.keys(errors).length > 0) return { isValid: false, errors };
  return { isValid: true, errors: {}, value: { label, isActive: source.isActive !== false, categoryId } };
}

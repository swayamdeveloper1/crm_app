import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authMiddleware';
import {
  catalog as reportCatalog,
  exportReport,
  run as runBuilderReport,
  savedCreate,
  savedIndex,
  savedRemove,
  savedUpdate
} from '../reports/reportBuilder.controller';
import {
  activities, assignees, complaint, complaintAccounts, complaintLinks, complaints, complaintStatus, convertHandler, createActivityHandler, createComplaintHandler, reassignComplaintHandler,
  createOpportunityHandler, createProductHandler, createQuotationHandler, createTaskHandler, decisionHandler, discount, masterCreate, masterUpdate, updateProductHandler,
  acknowledgeHandler, masters, notificationStream, notificationSummaryHandler, notifications, opportunity, opportunities, pdfHandler, products, quotation, quotations, readNotification, snoozeHandler,
  readNotifications, report, responseHandler, reviseHandler, saveDiscount, saveTemplate, sendHandler, stageHandler, submitHandler, task, taskStatus, tasks, templates,
  updateOpportunityHandler, updateQuotationHandler, updateTaskHandler
} from './pipeline.controller';

export const opportunityRoutes = Router();
opportunityRoutes.get('/', authenticate, authorize('opportunities.read'), opportunities);
opportunityRoutes.post('/from-enquiry/:enquiryId', authenticate, authorize('opportunities.write'), convertHandler);
opportunityRoutes.post('/', authenticate, authorize('opportunities.write'), createOpportunityHandler);
opportunityRoutes.get('/:id', authenticate, authorize('opportunities.read'), opportunity);
opportunityRoutes.put('/:id', authenticate, authorize('opportunities.write'), updateOpportunityHandler);
opportunityRoutes.patch('/:id/stage', authenticate, authorize('opportunities.write'), stageHandler);

export const activityRoutes = Router();
activityRoutes.get('/', authenticate, authorize('activities.read'), activities);
activityRoutes.post('/', authenticate, authorize('activities.write'), createActivityHandler);

export const taskRoutes = Router();
taskRoutes.get('/', authenticate, authorize('tasks.read'), tasks);
taskRoutes.post('/', authenticate, authorize('tasks.write'), createTaskHandler);
taskRoutes.get('/:id', authenticate, authorize('tasks.read'), task);
taskRoutes.put('/:id', authenticate, authorize('tasks.write'), updateTaskHandler);
taskRoutes.patch('/:id/status', authenticate, authorize('tasks.write'), taskStatus);

export const quotationRoutes = Router();
quotationRoutes.get('/', authenticate, authorize('quotations.read'), quotations);
quotationRoutes.post('/', authenticate, authorize('quotations.write'), createQuotationHandler);
quotationRoutes.get('/:id/pdf', authenticate, authorize('quotations.read'), pdfHandler);
quotationRoutes.get('/:id', authenticate, authorize('quotations.read'), quotation);
quotationRoutes.put('/:id', authenticate, authorize('quotations.write'), updateQuotationHandler);
quotationRoutes.post('/:id/submit', authenticate, authorize('quotations.write'), submitHandler);
quotationRoutes.post('/:id/decision', authenticate, authorize('quotations.approve'), decisionHandler);
quotationRoutes.post('/:id/send', authenticate, authorize('quotations.write'), sendHandler);
quotationRoutes.post('/:id/response', authenticate, authorize('quotations.write'), responseHandler);
quotationRoutes.post('/:id/revise', authenticate, authorize('quotations.write'), reviseHandler);

export const complaintRoutes = Router();
complaintRoutes.get('/lookups/accounts', authenticate, authorize('complaints.write'), complaintAccounts);
complaintRoutes.get('/lookups/accounts/:accountId', authenticate, authorize('complaints.write'), complaintLinks);
complaintRoutes.get('/lookups/assignees', authenticate, authorize('complaints.write'), assignees);
complaintRoutes.get('/', authenticate, authorize('complaints.read'), complaints);
complaintRoutes.post('/', authenticate, authorize('complaints.write'), createComplaintHandler);
complaintRoutes.get('/:id', authenticate, authorize('complaints.read'), complaint);
complaintRoutes.patch('/:id/status', authenticate, authorize('complaints.write'), complaintStatus);
complaintRoutes.patch('/:id/assignee', authenticate, authorize('complaints.write'), reassignComplaintHandler);

export const productRoutes = Router();
productRoutes.get('/', authenticate, authorize('products.read'), products);
productRoutes.post('/', authenticate, authorize('products.write'), createProductHandler);
productRoutes.patch('/:id', authenticate, authorize('products.write'), updateProductHandler);

export const masterListRoutes = Router();
masterListRoutes.get('/lists', authenticate, authorize('masters.read'), masters);
masterListRoutes.get('/reference', authenticate, masters);
masterListRoutes.get('/discount-policy', authenticate, authorize('masters.read'), discount);
masterListRoutes.put('/discount-policy', authenticate, authorize('masters.write'), saveDiscount);
masterListRoutes.get('/notification-templates', authenticate, authorize('masters.read'), templates);
masterListRoutes.put('/notification-templates/:kind', authenticate, authorize('masters.write'), saveTemplate);
masterListRoutes.post('/:kind', authenticate, authorize('masters.write'), masterCreate);
masterListRoutes.put('/:kind/:id', authenticate, authorize('masters.write'), masterUpdate);

export const notificationRoutes = Router();
notificationRoutes.get('/stream', authenticate, authorize('notifications.read'), notificationStream);
notificationRoutes.get('/summary', authenticate, authorize('notifications.read'), notificationSummaryHandler);
notificationRoutes.get('/', authenticate, authorize('notifications.read'), notifications);
notificationRoutes.post('/read-all', authenticate, authorize('notifications.read'), readNotifications);
notificationRoutes.post('/:id/read', authenticate, authorize('notifications.read'), readNotification);
notificationRoutes.post('/:id/snooze', authenticate, authorize('notifications.read'), snoozeHandler);
notificationRoutes.post('/:id/acknowledge', authenticate, authorize('notifications.read'), acknowledgeHandler);

export const reportRoutes = Router();
reportRoutes.get('/summary', authenticate, authorize('reports.read'), report);
reportRoutes.get('/builder/catalog', authenticate, authorize('reports.read'), reportCatalog);
reportRoutes.post('/builder/run', authenticate, authorize('reports.read'), runBuilderReport);
reportRoutes.post('/builder/export', authenticate, authorize('reports.read'), exportReport);
reportRoutes.get('/saved', authenticate, authorize('reports.read'), savedIndex);
reportRoutes.post('/saved', authenticate, authorize('reports.read'), savedCreate);
reportRoutes.put('/saved/:id', authenticate, authorize('reports.read'), savedUpdate);
reportRoutes.delete('/saved/:id', authenticate, authorize('reports.read'), savedRemove);

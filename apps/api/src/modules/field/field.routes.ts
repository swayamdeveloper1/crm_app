import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authMiddleware';
import { checkInHandler, checkOutHandler, competitor, competitors, createCompetitorHandler, createInterestHandler, createVisitHandler, interestCategories, interests, updateCompetitorHandler, updateInterestHandler, visit, visitAssignees, visitOutcomeHandler, visits } from './field.controller';

export const visitRoutes = Router();
visitRoutes.get('/', authenticate, authorize('visits.read'), visits);
visitRoutes.get('/assignees', authenticate, authorize('visits.write'), visitAssignees);
visitRoutes.post('/', authenticate, authorize('visits.write'), createVisitHandler);
visitRoutes.get('/:id', authenticate, authorize('visits.read'), visit);
visitRoutes.post('/:id/check-in', authenticate, authorize('visits.write'), checkInHandler);
visitRoutes.post('/:id/check-out', authenticate, authorize('visits.write'), checkOutHandler);
visitRoutes.patch('/:id/outcome', authenticate, authorize('visits.write'), visitOutcomeHandler);

export const interestRoutes = Router();
interestRoutes.get('/categories', authenticate, authorize('product_interest.read'), interestCategories);
interestRoutes.get('/', authenticate, authorize('product_interest.read'), interests);
interestRoutes.post('/', authenticate, authorize('product_interest.write'), createInterestHandler);
interestRoutes.put('/:id', authenticate, authorize('product_interest.write'), updateInterestHandler);

export const competitorRoutes = Router();
competitorRoutes.get('/', authenticate, authorize('competitor_intel.read'), competitors);
competitorRoutes.post('/', authenticate, authorize('competitor_intel.write'), createCompetitorHandler);
competitorRoutes.get('/:id', authenticate, authorize('competitor_intel.read'), competitor);
competitorRoutes.put('/:id', authenticate, authorize('competitor_intel.write'), updateCompetitorHandler);

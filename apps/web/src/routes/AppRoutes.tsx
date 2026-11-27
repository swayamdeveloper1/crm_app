import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { HomePage } from '../pages/HomePage';
import { LoginPage } from '../pages/LoginPage';
import PrivacyPolicy from '../components/common/PrivacyPolicy';
import { DashboardPage } from '../pages/DashboardPage';
import { TeamPerformancePage } from '../pages/TeamPerformancePage';
import { UsersPage } from '../pages/UsersPage';
import { UserEditPage } from '../pages/UserEditPage';
import { TeamsPage } from '../pages/TeamsPage';
import { OrganizationPage } from '../pages/OrganizationPage';
import { PasswordPage } from '../pages/PasswordPage';
import { ResetPasswordPage } from '../pages/ResetPasswordPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { ProtectedRoute } from './ProtectedRoute';
import { CrmShell } from '../features/crm/CrmShell';
import { AccountsPage } from '../features/accounts/AccountsPage';
import { AccountForm } from '../features/accounts/AccountForm';
import { AccountDetail } from '../features/accounts/AccountDetail';
import { ContactsPage } from '../features/contacts/ContactsPage';
import { ContactForm } from '../features/contacts/ContactForm';
import { ContactDetail } from '../features/contacts/ContactDetail';
import { ProjectsPage } from '../features/projects/ProjectsPage';
import { ProjectForm } from '../features/projects/ProjectForm';
import { ProjectDetail } from '../features/projects/ProjectDetail';
import { EnquiriesPage } from '../features/enquiries/EnquiriesPage';
import { EnquiryForm } from '../features/enquiries/EnquiryForm';
import { EnquiryDetail } from '../features/enquiries/EnquiryDetail';
import { ActivitiesPage, ComplaintDetail, ComplaintsPage, MastersPage, NotificationsPage, OpportunitiesPage, OpportunityDetail, OpportunityForm, ProductsPage, QuotationDetail, QuotationForm, QuotationsPage, ReportsPage, TaskDetail, TaskForm, TasksPage } from '../features/pipeline/WorkPages';
import { AuditLogPage } from '../features/crm/AuditLogPage';
import { RolesPage } from '../features/roles/RolesPage';
import { CompetitorDetail, CompetitorForm, CompetitorPage, ProductInterestPage, VisitDetail, VisitForm, VisitsPage } from '../features/field/FieldPages';

export function AppRoutes() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/privacy-policy" element={<PrivacyPolicy />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route element={<ProtectedRoute><CrmShell /></ProtectedRoute>}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/dashboard/team-performance" element={<ProtectedRoute permission="reports.read"><TeamPerformancePage /></ProtectedRoute>} />
          <Route path="/dashboard/accounts" element={<ProtectedRoute permission="accounts.read"><AccountsPage /></ProtectedRoute>} />
          <Route path="/dashboard/accounts/new" element={<ProtectedRoute permission="accounts.write"><AccountForm /></ProtectedRoute>} />
          <Route path="/dashboard/accounts/:id/edit" element={<ProtectedRoute permission="accounts.write"><AccountForm /></ProtectedRoute>} />
          <Route path="/dashboard/accounts/:id" element={<ProtectedRoute permission="accounts.read"><AccountDetail /></ProtectedRoute>} />
          <Route path="/dashboard/contacts" element={<ProtectedRoute permission="contacts.read"><ContactsPage /></ProtectedRoute>} />
          <Route path="/dashboard/contacts/new" element={<ProtectedRoute permission="contacts.write"><ContactForm /></ProtectedRoute>} />
          <Route path="/dashboard/contacts/:id/edit" element={<ProtectedRoute permission="contacts.write"><ContactForm /></ProtectedRoute>} />
          <Route path="/dashboard/contacts/:id" element={<ProtectedRoute permission="contacts.read"><ContactDetail /></ProtectedRoute>} />
          <Route path="/dashboard/projects" element={<ProtectedRoute permission="projects.read"><ProjectsPage /></ProtectedRoute>} />
          <Route path="/dashboard/projects/new" element={<ProtectedRoute permission="projects.write"><ProjectForm /></ProtectedRoute>} />
          <Route path="/dashboard/projects/:id/edit" element={<ProtectedRoute permission="projects.write"><ProjectForm /></ProtectedRoute>} />
          <Route path="/dashboard/projects/:id" element={<ProtectedRoute permission="projects.read"><ProjectDetail /></ProtectedRoute>} />
          <Route path="/dashboard/enquiries" element={<ProtectedRoute permission="enquiries.read"><EnquiriesPage /></ProtectedRoute>} />
          <Route path="/dashboard/enquiries/new" element={<ProtectedRoute permission="enquiries.write"><EnquiryForm /></ProtectedRoute>} />
          <Route path="/dashboard/enquiries/:id/edit" element={<ProtectedRoute permission="enquiries.write"><EnquiryForm /></ProtectedRoute>} />
          <Route path="/dashboard/enquiries/:id" element={<ProtectedRoute permission="enquiries.read"><EnquiryDetail /></ProtectedRoute>} />
          <Route path="/dashboard/activities" element={<ProtectedRoute permission="activities.read"><ActivitiesPage /></ProtectedRoute>} />
          <Route path="/dashboard/visits" element={<ProtectedRoute permission="visits.read"><VisitsPage /></ProtectedRoute>} />
          <Route path="/dashboard/visits/plan" element={<ProtectedRoute permission="visits.write"><VisitForm mode="PLAN" /></ProtectedRoute>} />
          <Route path="/dashboard/visits/log" element={<ProtectedRoute permission="visits.write"><VisitForm mode="LOG" /></ProtectedRoute>} />
          <Route path="/dashboard/visits/:id" element={<ProtectedRoute permission="visits.read"><VisitDetail /></ProtectedRoute>} />
          <Route path="/dashboard/product-interest" element={<ProtectedRoute permission="product_interest.read"><ProductInterestPage /></ProtectedRoute>} />
          <Route path="/dashboard/competitors" element={<ProtectedRoute permission="competitor_intel.read"><CompetitorPage /></ProtectedRoute>} />
          <Route path="/dashboard/competitors/new" element={<ProtectedRoute permission="competitor_intel.write"><CompetitorForm /></ProtectedRoute>} />
          <Route path="/dashboard/competitors/:id/edit" element={<ProtectedRoute permission="competitor_intel.write"><CompetitorForm /></ProtectedRoute>} />
          <Route path="/dashboard/competitors/:id" element={<ProtectedRoute permission="competitor_intel.read"><CompetitorDetail /></ProtectedRoute>} />
          <Route path="/dashboard/opportunities" element={<ProtectedRoute permission="opportunities.read"><OpportunitiesPage /></ProtectedRoute>} />
          <Route path="/dashboard/opportunities/new" element={<ProtectedRoute permission="opportunities.write"><OpportunityForm /></ProtectedRoute>} />
          <Route path="/dashboard/opportunities/:id/edit" element={<ProtectedRoute permission="opportunities.write"><OpportunityForm /></ProtectedRoute>} />
          <Route path="/dashboard/opportunities/:id" element={<ProtectedRoute permission="opportunities.read"><OpportunityDetail /></ProtectedRoute>} />
          <Route path="/dashboard/quotations" element={<ProtectedRoute permission="quotations.read"><QuotationsPage /></ProtectedRoute>} />
          <Route path="/dashboard/quotations/new" element={<ProtectedRoute permission="quotations.write"><QuotationForm /></ProtectedRoute>} />
          <Route path="/dashboard/quotations/:id/edit" element={<ProtectedRoute permission="quotations.write"><QuotationForm /></ProtectedRoute>} />
          <Route path="/dashboard/quotations/:id" element={<ProtectedRoute permission="quotations.read"><QuotationDetail /></ProtectedRoute>} />
          <Route path="/dashboard/tasks" element={<ProtectedRoute permission="tasks.read"><TasksPage /></ProtectedRoute>} />
          <Route path="/dashboard/tasks/new" element={<ProtectedRoute permission="tasks.write"><TaskForm /></ProtectedRoute>} />
          <Route path="/dashboard/tasks/:id/edit" element={<ProtectedRoute permission="tasks.write"><TaskForm /></ProtectedRoute>} />
          <Route path="/dashboard/tasks/:id" element={<ProtectedRoute permission="tasks.read"><TaskDetail /></ProtectedRoute>} />
          <Route path="/dashboard/followups" element={<ProtectedRoute permission="tasks.read"><TasksPage /></ProtectedRoute>} />
          <Route path="/dashboard/complaints" element={<ProtectedRoute permission="complaints.read"><ComplaintsPage /></ProtectedRoute>} />
          <Route path="/dashboard/complaints/:id" element={<ProtectedRoute permission="complaints.read"><ComplaintDetail /></ProtectedRoute>} />
          <Route path="/dashboard/products" element={<ProtectedRoute permission="products.read"><ProductsPage /></ProtectedRoute>} />
          <Route path="/dashboard/insights" element={<ProtectedRoute permission="products.read"><ProductsPage /></ProtectedRoute>} />
          <Route path="/dashboard/reports" element={<ProtectedRoute permission="reports.read"><ReportsPage /></ProtectedRoute>} />
          <Route path="/dashboard/notifications" element={<ProtectedRoute permission="notifications.read"><NotificationsPage /></ProtectedRoute>} />
          <Route path="/dashboard/masters" element={<ProtectedRoute permission="masters.read"><MastersPage /></ProtectedRoute>} />
          <Route path="/dashboard/roles" element={<ProtectedRoute permission="roles.read"><RolesPage /></ProtectedRoute>} />
          <Route path="/dashboard/users" element={<ProtectedRoute permission="users.read"><UsersPage /></ProtectedRoute>} />
          <Route path="/dashboard/users/new" element={<ProtectedRoute permission="users.write"><UserEditPage /></ProtectedRoute>} />
          <Route path="/dashboard/users/:id" element={<ProtectedRoute permission="users.read"><UserEditPage /></ProtectedRoute>} />
          <Route path="/dashboard/teams" element={<ProtectedRoute permission="teams.view"><TeamsPage /></ProtectedRoute>} />
          <Route path="/dashboard/masters/organization" element={<ProtectedRoute permission="masters.read"><OrganizationPage /></ProtectedRoute>} />
          <Route path="/dashboard/audit" element={<ProtectedRoute permission="audit.read"><AuditLogPage /></ProtectedRoute>} />
          <Route path="/account/password" element={<ProtectedRoute permission="password.change"><PasswordPage /></ProtectedRoute>} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  );
}

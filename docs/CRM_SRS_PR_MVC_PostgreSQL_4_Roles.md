# CRM System --- SRS, Process Requirements & MVC Blueprint

> PostgreSQL database \| Four core roles \| Masters and entry forms

This Markdown document is intended as an implementation brief for an AI
coding agent. Treat it as the approved baseline specification unless the
project owner confirms a change.

CRM SYSTEM

SRS • Process Requirements • MVC Architecture

PostgreSQL Database \| Four Core Roles \| Masters & Entry Forms

  -----------------------------------------------------------------------
  Document detail                     Definition
  ----------------------------------- -----------------------------------
  Document type                       Functional and technical
                                      implementation blueprint

  Database                            PostgreSQL

  Core roles                          Admin, Sales Manager, Sales
                                      Executive, Service Executive

  Status                              Proposed baseline for development;
                                      confirm business-specific
                                      terminology before implementation

  Version                             1.0
  -----------------------------------------------------------------------

Purpose: provide a single, practical reference for business
stakeholders, UI designers, frontend developers, backend developers, and
database developers.

## Document control and assumptions

This specification defines a practical first-release CRM for a B2B
sales-and-service business. It assumes the CRM tracks
prospects/customers, contacts, enquiries, projects, sales opportunities,
activities, quotations, and customer complaints/service requests. If the
actual business is not a B2B sales-and-service operation, revise the
domain-specific fields before development.

-   Use PostgreSQL as the system of record.
-   Use exactly four initial roles. Do not create separate viewer,
    service manager, commercial approver, or super-admin roles in the
    first release.
-   Use configurable permissions and ownership scopes so additional
    roles can be introduced later without redesigning every module.
-   The backend is the security authority. Hiding a button in the
    frontend is not access control.
-   Every important business record should store created_by, updated_by,
    created_at, updated_at, and relevant owner/assignee fields.
-   Use soft deletion or inactive flags for business masters and
    transactional records where historical traceability is required.
    Avoid hard-deleting records with transaction history. \## 1. SRS ---
    Software Requirements Specification

### 1.1 Purpose

The CRM will centralize the lifecycle from enquiry capture through sales
conversion and post-sale complaint handling. It will provide controlled
access, a common customer history, follow-up reminders, quotation
approvals, pipeline visibility, and service tracking.

### 1.2 Objectives

-   Maintain a single, searchable source of truth for prospects,
    customers, contacts, projects, and interactions.
-   Ensure every active enquiry/opportunity has an accountable owner and
    a next action.
-   Track opportunity stages, expected value, probability, and target
    closing date.
-   Prepare quotations with line items, discounts, taxes, revisions, and
    approval history.
-   Register and resolve customer complaints with ownership, priority,
    SLA target, and closure evidence.
-   Provide role-based dashboards and reports without exposing
    unauthorized records.
-   Maintain audit history for sensitive and commercially important
    actions. \## 1.3 Scope

  -----------------------------------------------------------------------
  In scope --- Release 1              Out of scope --- unless separately
                                      approved
  ----------------------------------- -----------------------------------
  Authentication, user                Complex ERP, inventory valuation,
  administration, four roles and      accounting ledger
  permissions                         

  Prospects/accounts and contact      Automated marketing campaign
  management                          orchestration

  Enquiries, projects, opportunities  AI lead scoring or LLM-based
  and sales activities                decisions

  Tasks, reminders, calls, meetings   Native mobile apps (responsive web
  and visits                          first)

  Products/services catalogue and     Full procurement, warehouse and
  quotation workflow                  dispatch management

  Complaints/service requests and     Advanced field-service route
  resolution tracking                 optimization

  Dashboards, operational reports,    Third-party integrations unless
  audit logs, attachments             scoped separately
  -----------------------------------------------------------------------

### 1.4 Users and role definitions

  -----------------------------------------------------------------------
  Role                    Main responsibility     Typical record scope
  ----------------------- ----------------------- -----------------------
  Admin                   System setup, users,    All records
                          roles, masters, all     
                          records, audit and      
                          configuration           

  Sales Manager           Manage sales team,      Team records and
                          assign work, monitor    records explicitly
                          pipeline,               shared with them
                          approve/reject          
                          quotations, sales       
                          reporting               

  Sales Executive         Capture and manage      Own/assigned records
                          assigned prospects,     
                          enquiries,              
                          opportunities,          
                          activities and          
                          quotations              

  Service Executive       Handle assigned         Assigned service
                          complaints/service      records and linked
                          requests,               customer/project
                          investigation, service  context
                          actions and resolution  
  -----------------------------------------------------------------------

### 1.5 Functional requirements

  ----------------------------------------------------------------------------------
  ID                      Module                  Requirement
  ----------------------- ----------------------- ----------------------------------
  FR-001                  Authentication          Users can sign in and sign out
                                                  securely. Disabled users cannot
                                                  sign in. Password reset/change
                                                  must be supported.

  FR-002                  User administration     Admin can create, edit, deactivate
                                                  users and assign one or more of
                                                  the four allowed roles. Do not
                                                  permit self-escalation.

  FR-003                  Role permissions        Backend endpoints enforce module
                                                  permissions and record scope. UI
                                                  navigation/actions reflect the
                                                  same permissions.

  FR-004                  Masters                 Admin manages configurable
                                                  masters. In-use master values are
                                                  deactivated, not physically
                                                  deleted.

  FR-005                  Prospect/account        Authorized sales users can create,
                                                  search, view and update
                                                  prospect/customer profiles and
                                                  their status.

  FR-006                  Contacts                Users can maintain multiple
                                                  contacts per account, including
                                                  designation, phone, email and
                                                  primary-contact flag.

  FR-007                  Enquiry                 Sales Executive can register
                                                  enquiries with source,
                                                  requirement, product/service
                                                  interest, priority, owner and next
                                                  follow-up.

  FR-008                  Project                 Sales users can link an
                                                  enquiry/opportunity to a
                                                  project/site, including location
                                                  and customer stakeholders.

  FR-009                  Opportunity             Sales Executive can create and
                                                  update opportunities; Sales
                                                  Manager can view team pipeline and
                                                  manage assignments.

  FR-010                  Activities              Users can log calls, emails,
                                                  meetings, visits and notes against
                                                  relevant CRM records.

  FR-011                  Tasks and reminders     Users can create assigned tasks
                                                  with due date, priority and
                                                  status. Overdue tasks are
                                                  highlighted and reminder
                                                  notifications are generated.

  FR-012                  Products/services       Authorized users can view an
                                                  active catalogue. Admin maintains
                                                  product/service, unit, tax and
                                                  price reference data.

  FR-013                  Quotation               Sales Executive drafts and submits
                                                  quotations. Sales Manager approves
                                                  or rejects. Admin has full
                                                  administrative access.

  FR-014                  Quotation revision      Every submitted/approved quotation
                                                  revision is retained. A revised
                                                  commercial offer must not
                                                  overwrite an earlier issued
                                                  version.

  FR-015                  Complaint/service       Service Executive registers or
                          request                 updates assigned complaints,
                                                  priority, category, SLA,
                                                  investigation, actions and
                                                  resolution.

  FR-016                  Complaint closure       Service Executive requests closure
                                                  with resolution details/evidence.
                                                  Define whether Sales Manager or
                                                  Admin must approve closure before
                                                  production use.

  FR-017                  Attachments             Users can upload permitted files
                                                  to records. File metadata,
                                                  uploader, upload time and access
                                                  scope are stored.

  FR-018                  Dashboard               Dashboard cards and charts are
                                                  calculated from authorized records
                                                  and provide drill-down to the
                                                  corresponding filtered list.

  FR-019                  Reports                 Provide sales, activity,
                                                  opportunity, quotation, follow-up
                                                  and complaint reports with date,
                                                  owner, status and team filters.

  FR-020                  Audit                   Record important
                                                  create/update/delete/deactivate,
                                                  assignment, approval, rejection,
                                                  status transition and login
                                                  events.

  FR-021                  Search and filters      List screens support keyword
                                                  search, pagination, sorting and
                                                  relevant filters.

  FR-022                  Notifications           In-app notifications are generated
                                                  for assignments, due/overdue
                                                  tasks, quotation decisions and
                                                  complaint SLA milestones.
  ----------------------------------------------------------------------------------

### 1.6 Non-functional requirements

  -----------------------------------------------------------------------
  Area                                Requirement
  ----------------------------------- -----------------------------------
  Security                            Hash passwords with a modern
                                      password-hashing algorithm; use
                                      secure sessions/tokens; validate
                                      authorization on every protected
                                      API.

  Database                            Use PostgreSQL foreign keys, unique
                                      constraints, check constraints and
                                      indexes for integrity and
                                      performance.

  Performance                         Target normal list/detail requests
                                      under 2 seconds at expected initial
                                      load; use pagination and indexed
                                      filters.

  Availability                        Define hosting, backup, recovery
                                      and uptime targets before
                                      production launch.

  Auditability                        Keep actor, timestamp, action,
                                      record type/id and relevant
                                      before/after values for critical
                                      changes.

  Usability                           Responsive desktop/tablet/mobile
                                      layouts, consistent forms,
                                      validation messages and clear
                                      empty/loading/error states.

  Maintainability                     Separate controllers, services,
                                      repositories/data access,
                                      validation and authorization
                                      policies.

  Data protection                     Restrict personal/contact data by
                                      role and record scope; define
                                      retention and export rules.

  Backup                              Automated PostgreSQL backups with
                                      documented restore testing and
                                      retention.
  -----------------------------------------------------------------------

### 1.7 Key business rules

-   A prospect/account should have a unique account code. Duplicate
    detection should check normalized name plus phone/email and be
    reviewable rather than silently merging records.
-   Every active enquiry and opportunity must have an owner,
    stage/status, and next action or a documented reason why no next
    action is required.
-   A quotation cannot be marked Approved by the creator unless that
    user separately has the Sales Manager approval permission. In the
    four-role model, approval belongs to Sales Manager or Admin.
-   Approved quotation versions are immutable. Changes create a new
    revision linked to the previous revision.
-   A closed/won opportunity should have a linked accepted quotation or
    a documented reason for conversion without quotation.
-   A complaint must have a customer/account, description, priority,
    assigned Service Executive, status and received date.
-   All status changes that affect business workflow must be validated
    server-side and logged.
-   Do not cascade-delete customers, opportunities, quotations or
    complaints when a related master/user is deactivated. \### 1.8
    Status models

  -----------------------------------------------------------------------
  Entity                              Suggested lifecycle
  ----------------------------------- -----------------------------------
  Account                             Prospect → Qualified → Customer →
                                      Inactive (allow controlled
                                      correction)

  Enquiry                             New → Assigned → Contacted →
                                      Qualified / Not Qualified →
                                      Converted / Closed

  Opportunity                         Qualification → Needs Analysis →
                                      Proposal/Quotation → Negotiation →
                                      Won / Lost

  Task                                Open → In Progress → Completed /
                                      Cancelled; overdue is derived from
                                      due date

  Quotation                           Draft → Submitted → Approved /
                                      Rejected → Sent → Accepted /
                                      Declined / Expired

  Complaint                           New → Assigned → In Progress →
                                      Waiting for Customer/Parts →
                                      Resolved → Closed; Reopened if
                                      justified
  -----------------------------------------------------------------------

## 2. PR --- Process Requirements

### 2.1 Enquiry-to-opportunity process

1.  Sales Executive captures an enquiry with source, contact,
    requirement, expected value if known, priority and requested
    response date.

2.  System checks for possible duplicate account/contact and displays
    matching records.

3.  Sales Manager reviews the team queue and assigns/reassigns an owner
    when required.

4.  Sales Executive contacts the prospect and logs
    call/email/meeting/visit activity.

5.  If qualified, create or link an account/project and convert the
    enquiry into an opportunity. Preserve the original enquiry history.

6.  If not qualified, record a mandatory reason and close the enquiry.

7.  Set next follow-up task and due date. Overdue follow-ups appear on
    dashboard and reminder queue. \### 2.2 Account and contact
    management

8.  Create the account/prospect before or during enquiry capture; avoid
    duplicate account creation.

9.  Capture legal/display name, account type, industry, address,
    location, website and communication details.

10. Add one or more contacts; designate a primary contact and record the
    contact's role in the buying process.

11. Link projects, enquiries, opportunities, quotations, activities and
    complaints to the account.

12. When a prospect becomes a customer, change its lifecycle status; do
    not create a second customer record. \### 2.3 Opportunity and sales
    pipeline process

13. Create opportunity from a qualified enquiry or directly against an
    existing account when permitted.

14. Enter opportunity title, account, project, product/service interest,
    estimated amount, expected close date, stage, probability and owner.

15. Update stage only through permitted transitions; capture loss reason
    when marked Lost.

16. Sales Manager reviews pipeline by stage, expected close date, owner
    and value.

17. When marked Won, link the accepted quotation or capture an approved
    exception reason. \### 2.4 Quotation process and approval

18. Sales Executive selects account, contact, project and opportunity,
    then adds catalogue items and quantities.

19. System calculates line totals, discounts, taxes and grand total on
    the server; client calculations are for preview only.

20. Sales Executive saves Draft and submits it for approval.

21. Sales Manager reviews commercial terms, discount and margin policy
    (if configured), then Approves or Rejects with mandatory remarks.

22. On approval, generate a versioned quotation number/PDF and allow it
    to be marked Sent.

23. Record customer response as Accepted, Declined, or Negotiation. A
    changed offer creates a new revision, retaining the old one. \###
    2.5 Complaint/service request process

24. Create complaint against an account and optionally a project,
    product or quotation/invoice reference.

25. Capture complaint type, description, received date, impact,
    priority, attachments and preferred contact.

26. Assign to a Service Executive. The assignee acknowledges and updates
    status.

27. Record investigation notes, customer communication, service actions,
    parts/visit details if applicable and target resolution date.

28. If waiting for customer or external dependency, record reason and
    next review date.

29. Enter resolution summary and evidence, then request closure. Keep
    closure actor/time and reopening history. \### 2.6 Task, activity
    and reminder process

30. Create a task from an account, enquiry, opportunity, quotation or
    complaint.

31. Select activity type, owner/assignee, due date/time, priority,
    reminder time and description.

32. User logs outcome and completes the task; incomplete tasks remain
    visible and overdue tasks are flagged.

33. Reminder service checks due tasks on a scheduled basis and creates
    in-app notifications; avoid sending duplicate reminders. \### 2.7
    Role-permission matrix

  ---------------------------------------------------------------------------------
  Module / action     Admin          Sales Manager    Sales          Service
                                                      Executive      Executive
  ------------------- -------------- ---------------- -------------- --------------
  Users and roles     Full           No access        No access      No access

  Masters             Full           View             View           View

  Accounts and        All            Team             Own/assigned   View linked
  contacts                                                           context

  Projects            All            Team             Own/assigned   View linked
                                                                     context

  Enquiries           All            Team             Own/assigned   No access

  Activities and      All            Team             Own            Own/assigned
  tasks                                                              service tasks

  Opportunities       All            Team             Own/assigned   No access

  Products/services   Full           View             View           View

  Quotations          All            Approve/reject   Create/edit    No access
                                     and view team    draft/submit   
                                                      own            

  Complaints          All            View team        View linked    Assigned cases
                                                      context        

  Reports             All            Sales reports    Own            Service
                                                      performance    reports

  Audit history       Full           No access        No access      No access
  ---------------------------------------------------------------------------------

Permission note: 'Team' means records belonging to users in the
manager's configured team or explicitly shared with the manager.
'Own/assigned' means the current user's ownership/assignment scope.
Admin bypass must still be audited.

## 3. Masters required

Masters are reference/configuration data. Set them up before
transactional entry. Keep master screens under Admin; other roles
receive read-only access only where shown.

  -----------------------------------------------------------------------
  Master                  Purpose / key fields    Priority
  ----------------------- ----------------------- -----------------------
  Organization / business Legal name, display     Required
  profile                 name, address, logo,    
                          tax identifiers,        
                          currency, timezone,     
                          contact details         

  Users and role          Name, email/login,      Required
  assignments             active flag, role,      
                          team/manager, password  
                          reset controls          

  Teams / sales groups    Team name, manager,     Required
                          members, active flag;   
                          supports team data      
                          scope                   

  Enquiry sources         Website, referral,      Required
                          call, email,            
                          exhibition, social,     
                          partner, other          

  Industry / customer     Industry, segment,      Required
  segments                description, active     
                          flag                    

  Account types           Prospect, Customer,     Required
                          Partner, Vendor (only   
                          if vendor is genuinely  
                          in scope)               

  Lead/enquiry categories Product inquiry,        Required
                          service inquiry,        
                          project inquiry,        
                          pricing request, other  

  Enquiry lost/closed     No requirement, budget, Required
  reasons                 competitor, no          
                          response, duplicate,    
                          invalid, other          

  Opportunity stages      Stage name, sequence,   Required
                          probability default,    
                          active flag, terminal   
                          flag                    

  Opportunity lost        Price, competitor,      Required
  reasons                 timing, project         
                          cancelled, no budget,   
                          no decision, other      

  Products / services     Code, name,             Required if quoting
                          description, category,  
                          unit, default price,    
                          tax category, active    
                          flag                    

  Product/service         Category code, name,    Required if catalogue
  categories              parent category if      is used
                          needed                  

  Units of measure        Each, set, hour, day,   Required if quoting
                          meter, square meter,    
                          etc. as relevant        

  Tax rates / tax         Tax code, rate,         Required if applicable
  categories              effective date,         
                          inclusive/exclusive     
                          rule                    

  Quotation terms         Payment terms,          Recommended
                          delivery/validity       
                          terms, warranty,        
                          standard notes          

  Discount/approval       Maximum discount        Recommended
  policy                  thresholds, approval    
                          rules, effective dates  

  Activity types          Call, email, meeting,   Required
                          visit, demo, note,      
                          other                   

  Task priorities         Low, Normal, High,      Required
                          Urgent; sort order      

  Complaint categories    Product, installation,  Required
                          delivery, quality,      
                          billing, support, other 

  Complaint priorities /  Priority, response      Required
  SLA                     target, resolution      
                          target, business        
                          calendar                

  Complaint statuses /    Status values,          Required
  resolution codes        resolution type,        
                          closure reasons         

  Countries / states /    Address dropdowns; use  Recommended
  cities                  standardized values as  
                          needed                  

  Notification templates  Assignment, due         Recommended
                          reminder, overdue,      
                          quotation decision, SLA 
                          alert                   
  -----------------------------------------------------------------------

### 3.1 Master data governance

-   Use stable IDs/codes; display names may be edited without breaking
    historical transactions.
-   Use active/inactive flags and effective dates for changing rates or
    policies.
-   Do not hard-delete a master already referenced by transactions.
-   Restrict sensitive configuration such as discount thresholds and tax
    setup to Admin.
-   Avoid creating too many masters in release 1; start with the list
    marked Required and add only when a real workflow needs it. \## 4.
    Entry forms required

  -----------------------------------------------------------------------
  Form                    Who uses it             Important fields /
                                                  validation
  ----------------------- ----------------------- -----------------------
  Login / password reset  All users               Login ID, password;
                                                  secure reset; inactive
                                                  user blocked.

  User create/edit        Admin                   Name, email, login,
                                                  role, team, manager,
                                                  active flag; unique
                                                  login/email.

  Account / prospect form Sales Executive,        Account name,
                          Manager, Admin          type/status, industry,
                                                  phone/email, website,
                                                  address, source, owner;
                                                  duplicate warning.

  Contact form            Sales users             Account, full name,
                                                  designation, phone,
                                                  email, primary flag;
                                                  validate phone/email.

  Enquiry form            Sales Executive         Enquiry title, source,
                                                  account/contact,
                                                  category, requirement,
                                                  product interest,
                                                  priority, owner,
                                                  received date, next
                                                  follow-up.

  Project/site form       Sales users             Project name/code,
                                                  account, site address,
                                                  location, start/end
                                                  dates, project type,
                                                  stakeholders, status.

  Opportunity form        Sales Executive         Title, account,
                                                  project, source
                                                  enquiry,
                                                  value/currency, stage,
                                                  probability, expected
                                                  close date, owner,
                                                  competitor, next
                                                  action.

  Activity log form       Sales users / Service   Related record,
                          Executive               activity type,
                                                  date/time, subject,
                                                  notes, outcome, next
                                                  action, attachments.

  Task/follow-up form     All operational roles   Title, related record,
                                                  assignee, due
                                                  date/time, priority,
                                                  reminder, description,
                                                  status.

  Product/service form    Admin                   Code, name, category,
                                                  description, unit,
                                                  price, tax category,
                                                  active flag.

  Quotation header form   Sales Executive         Account, contact,
                                                  project, opportunity,
                                                  quote date, validity,
                                                  currency, terms,
                                                  billing/shipping
                                                  details.

  Quotation line-item     Sales Executive         Product/service,
  grid                                            description, quantity,
                                                  unit, rate, discount,
                                                  tax, line total; server
                                                  recalculation.

  Quotation approval      Sales Manager / Admin   Version, totals,
  screen                                          discount, margin/policy
                                                  warnings,
                                                  approve/reject,
                                                  mandatory remarks on
                                                  rejection.

  Quotation response form Sales Executive         Sent date, channel,
                                                  customer response,
                                                  response date, remarks,
                                                  next follow-up.

  Complaint/service       Service Executive /     Account, contact,
  request form            Admin                   project, category,
                                                  subject, description,
                                                  received date, impact,
                                                  priority, SLA,
                                                  assignee, attachments.

  Investigation/service   Assigned Service        Complaint, findings,
  update                  Executive               action taken, visit
                                                  date, parts/dependency,
                                                  customer update, next
                                                  review date.

  Resolution/closure form Assigned Service        Resolution code,
                          Executive; approval     summary, resolved date,
                          rule configurable       evidence, customer
                                                  confirmation, closure
                                                  request.

  Master maintenance      Admin                   Master code/name,
  forms                                           description, sort
                                                  order, active flag,
                                                  effective dates where
                                                  relevant.

  Team setup form         Admin                   Team name, manager,
                                                  members, active flag.
  -----------------------------------------------------------------------

### 4.1 Common form behavior

-   Show required fields clearly and validate on both frontend and
    backend.
-   Use searchable dropdowns for accounts, contacts, products, users and
    projects; do not load very large datasets at once.
-   Support Save Draft where the workflow requires a draft state.
-   Display record code, created date, created by, last updated date and
    owner on detail screens.
-   Warn about unsaved changes before navigation away.
-   Use server-generated record numbers for enquiries, opportunities,
    quotations and complaints.
-   Show field-level errors and preserve entered values after validation
    failure.
-   Prevent unauthorized users from submitting actions through direct
    API calls. \## 5. MVC architecture and recommended project structure

Recommended baseline: React frontend + backend API (for example
Node.js/Express or NestJS) + PostgreSQL. MVC applies most directly to
the backend. Keep business rules in services, not in route handlers or
UI components.

### 5.1 High-level architecture

  -----------------------------------------------------------------------
  Layer                               Responsibility
  ----------------------------------- -----------------------------------
  React UI (View)                     Pages, forms, tables, dashboards,
                                      navigation, client-side validation
                                      and API calls.

  API routes                          Map HTTP methods/URLs to
                                      controllers; apply authentication
                                      middleware.

  Controllers                         Parse request, call service, return
                                      consistent HTTP response; keep
                                      thin.

  Services (business logic)           Workflow rules, status transitions,
                                      approval checks, calculations,
                                      assignment and notifications.

  Models / repositories               Database queries, transactions and
                                      persistence; parameterized SQL or
                                      ORM.

  PostgreSQL                          Relational data, constraints,
                                      indexes, transactions, optional
                                      Row-Level Security.

  Background jobs                     Due reminders, overdue
                                      notifications, SLA alerts,
                                      scheduled reports and cleanup.
  -----------------------------------------------------------------------

### 5.2 Suggested backend folder structure

``` text
server/
  src/
    config/
      database.ts
      environment.ts
      logger.ts
    middleware/
      authenticate.ts
      authorize.ts
      validateRequest.ts
      errorHandler.ts
    routes/
      auth.routes.ts
      users.routes.ts
      masters.routes.ts
      accounts.routes.ts
      contacts.routes.ts
      enquiries.routes.ts
      projects.routes.ts
      opportunities.routes.ts
      activities.routes.ts
      tasks.routes.ts
      products.routes.ts
      quotations.routes.ts
      complaints.routes.ts
      reports.routes.ts
      notifications.routes.ts
    controllers/
      AuthController.ts
      UserController.ts
      MasterController.ts
      AccountController.ts
      ContactController.ts
      EnquiryController.ts
      ProjectController.ts
      OpportunityController.ts
      ActivityController.ts
      TaskController.ts
      ProductController.ts
      QuotationController.ts
      ComplaintController.ts
      ReportController.ts
    services/
      AuthService.ts
      PermissionService.ts
      AccountService.ts
      EnquiryService.ts
      OpportunityService.ts
      QuotationService.ts
      ComplaintService.ts
      TaskService.ts
      NotificationService.ts
      AuditService.ts
    models/                 # ORM models or domain entities
    repositories/           # SQL/ORM data-access functions
    validators/             # Request schemas
    jobs/
      taskReminder.job.ts
      complaintSla.job.ts
    utils/
      pagination.ts
      recordNumber.ts
      response.ts
    app.ts
    server.ts
  migrations/
  seeds/
  tests/
```

### 5.3 Suggested React frontend structure

``` text
client/
  src/
    app/
      router.tsx
      App.tsx
      providers/
    layouts/
      MainLayout.tsx
      AuthLayout.tsx
    components/
      common/
      forms/
      tables/
      feedback/
    features/
      dashboard/
      accounts/
      contacts/
      enquiries/
      projects/
      opportunities/
      activities/
      tasks/
      products/
      quotations/
      complaints/
      masters/
      users/
      reports/
      notifications/
    hooks/
    services/
      apiClient.ts
      authApi.ts
    permissions/
      Can.tsx
      permissionMap.ts
    utils/
    types/
    styles/
```

### 5.4 Example MVC request flow

Browser → API route → authenticate middleware → authorize permission +
record scope → request validation → controller → service/business rule →
repository/model → PostgreSQL transaction → audit/notification →
controller response → React view refresh.

### 5.5 Controller and service boundaries

  ------------------------------------------------------------------------
  Module                  Controller               Service
                          responsibilities         responsibilities
  ----------------------- ------------------------ -----------------------
  Enquiry                 Receive                  Duplicate check,
                          create/update/convert    assignment,
                          requests                 qualification rules,
                                                   conversion transaction,
                                                   audit

  Opportunity             Receive                  Validate stage
                          stage/value/owner        transition, probability
                          changes                  defaults, loss reason,
                                                   won conversion rules

  Quotation               Receive draft, submit,   Calculate totals,
                          approve/reject, issue    enforce approval
                          requests                 separation, versioning,
                                                   number generation,
                                                   immutable approved
                                                   revisions

  Complaint               Receive complaint and    SLA calculation,
                          service updates          assignment, status
                                                   transition, closure
                                                   validation, escalation
                                                   notifications

  Task                    Receive                  Due-date rules,
                          create/update/complete   reminder scheduling,
                          requests                 overdue derivation,
                                                   duplicate notification
                                                   prevention
  ------------------------------------------------------------------------

## 6. PostgreSQL database design

### 6.1 Core tables

  -----------------------------------------------------------------------
  Table                               Purpose / key columns
  ----------------------------------- -----------------------------------
  users                               id UUID PK, full_name, email
                                      UNIQUE, login_name UNIQUE,
                                      password_hash, is_active, team_id,
                                      manager_user_id, timestamps

  roles                               id UUID PK, code UNIQUE, name; seed
                                      exactly ADMIN, SALES_MANAGER,
                                      SALES_EXECUTIVE, SERVICE_EXECUTIVE

  permissions                         id UUID PK, code UNIQUE, module,
                                      action, description

  user_roles                          user_id FK, role_id FK;
                                      unique(user_id, role_id)

  role_permissions                    role_id FK, permission_id FK,
                                      scope; unique(role_id,
                                      permission_id, scope)

  teams                               id UUID PK, name, manager_user_id
                                      FK, is_active

  team_members                        team_id FK, user_id FK;
                                      unique(team_id,user_id)

  accounts                            id UUID PK, account_code UNIQUE,
                                      name, account_type_id,
                                      lifecycle_status, industry_id,
                                      owner_user_id FK, created_by FK

  contacts                            id UUID PK, account_id FK, name,
                                      designation, phone, email,
                                      is_primary

  projects                            id UUID PK, project_code UNIQUE,
                                      account_id FK, name, location,
                                      status, owner_user_id FK

  enquiries                           id UUID PK, enquiry_no UNIQUE,
                                      account_id FK nullable, contact_id
                                      FK nullable, source_id FK,
                                      category_id FK, owner_user_id FK,
                                      status, requirement,
                                      next_follow_up_at

  opportunities                       id UUID PK, opportunity_no UNIQUE,
                                      enquiry_id FK nullable, account_id
                                      FK, project_id FK nullable,
                                      owner_user_id FK, stage_id FK,
                                      amount, probability,
                                      expected_close_date, lost_reason_id
                                      FK

  activities                          id UUID PK, activity_type_id FK,
                                      related_entity_type,
                                      related_entity_id, owner_user_id
                                      FK, activity_at, outcome, notes

  tasks                               id UUID PK, task_no UNIQUE,
                                      related_entity_type,
                                      related_entity_id, assigned_to FK,
                                      due_at, priority_id FK, status,
                                      reminder_at

  products                            id UUID PK, sku UNIQUE, name,
                                      category_id FK, unit_id FK,
                                      default_price, tax_category_id FK,
                                      is_active

  quotations                          id UUID PK, quote_no UNIQUE,
                                      account_id FK, opportunity_id FK,
                                      project_id FK nullable,
                                      current_revision, status,
                                      created_by FK, approved_by FK
                                      nullable

  quotation_revisions                 id UUID PK, quotation_id FK,
                                      revision_no, quote_date,
                                      valid_until, subtotal,
                                      discount_total, tax_total,
                                      grand_total, terms, status;
                                      unique(quotation_id,revision_no)

  quotation_items                     id UUID PK, revision_id FK,
                                      product_id FK nullable,
                                      description, quantity, unit_id FK,
                                      rate, discount, tax_rate,
                                      line_total

  complaints                          id UUID PK, complaint_no UNIQUE,
                                      account_id FK, contact_id FK
                                      nullable, project_id FK nullable,
                                      category_id FK, priority_id FK,
                                      status, assigned_to FK,
                                      received_at, sla_due_at

  complaint_updates                   id UUID PK, complaint_id FK,
                                      update_type, notes, action_taken,
                                      created_by FK, created_at

  attachments                         id UUID PK, entity_type, entity_id,
                                      storage_key, file_name, mime_type,
                                      size_bytes, uploaded_by FK

  notifications                       id UUID PK, user_id FK, type,
                                      title, body, read_at,
                                      related_entity_type,
                                      related_entity_id

  audit_logs                          id UUID PK, actor_user_id FK,
                                      action, entity_type, entity_id,
                                      before_data JSONB, after_data
                                      JSONB, created_at
  -----------------------------------------------------------------------

### 6.2 Master tables

Use dedicated tables for values that need ownership, ordering,
reporting, validation or lifecycle management. Examples:
enquiry_sources, industries, account_types, enquiry_categories,
enquiry_close_reasons, opportunity_stages, opportunity_lost_reasons,
product_categories, units, tax_categories, activity_types,
task_priorities, complaint_categories, complaint_priorities,
complaint_statuses, resolution_codes, quotation_terms and sla_policies.

### 6.3 Database integrity and indexing

-   Use UUID primary keys and foreign keys for relationships; use
    human-readable business numbers generated safely by a database
    sequence or transactional number service.
-   Add unique constraints for normalized login/email, account code,
    enquiry number, opportunity number, quotation number/revision,
    complaint number and product SKU.
-   Add indexes on owner_user_id, assigned_to, team_id, status,
    stage_id, account_id, due_at, expected_close_date, created_at and
    common filter combinations.
-   Use CHECK constraints for non-negative quantity, valid probability
    range (0--100), positive/valid monetary amounts where appropriate,
    and date consistency.
-   Use database transactions for enquiry conversion, quotation revision
    submission/approval, and complaint closure.
-   Use NUMERIC/DECIMAL for money; do not use floating-point columns for
    financial calculations.
-   Store timestamps as TIMESTAMPTZ and standardize timezone handling.
-   Store attachments in object storage or a managed file store;
    PostgreSQL stores metadata and access linkage, not large binary
    files by default. \### 6.4 PostgreSQL Row-Level Security (RLS)
    recommendation

RLS can add defense-in-depth for team/owner scopes, but it is optional
for the first implementation if the API authorization layer is
rigorously tested. If using RLS, set the authenticated user and role
context safely for each database transaction/connection, ensure
connection-pool context cannot leak between users, and test policies for
every role. Never trust a user_id sent by the browser as the
authenticated identity.

## 7. API endpoint baseline

  -----------------------------------------------------------------------
  Area                                Example endpoints
  ----------------------------------- -----------------------------------
  Authentication                      POST /api/auth/login, POST
                                      /api/auth/logout, POST
                                      /api/auth/forgot-password, POST
                                      /api/auth/reset-password, GET
                                      /api/auth/me

  Users / roles                       GET/POST /api/users, GET/PATCH
                                      /api/users/:id, GET /api/roles, GET
                                      /api/permissions

  Masters                             GET /api/masters/:type, POST
                                      /api/masters/:type, PATCH
                                      /api/masters/:type/:id

  Accounts / contacts                 GET/POST /api/accounts, GET/PATCH
                                      /api/accounts/:id, POST
                                      /api/accounts/:id/contacts

  Enquiries                           GET/POST /api/enquiries, GET/PATCH
                                      /api/enquiries/:id, POST
                                      /api/enquiries/:id/convert

  Projects                            GET/POST /api/projects, GET/PATCH
                                      /api/projects/:id

  Opportunities                       GET/POST /api/opportunities,
                                      GET/PATCH /api/opportunities/:id,
                                      POST /api/opportunities/:id/close

  Activities / tasks                  GET/POST /api/activities, GET/POST
                                      /api/tasks, PATCH
                                      /api/tasks/:id/complete

  Quotations                          GET/POST /api/quotations, POST
                                      /api/quotations/:id/submit, POST
                                      /api/quotations/:id/approve, POST
                                      /api/quotations/:id/reject, POST
                                      /api/quotations/:id/revisions

  Complaints                          GET/POST /api/complaints, GET/PATCH
                                      /api/complaints/:id, POST
                                      /api/complaints/:id/updates, POST
                                      /api/complaints/:id/resolve, POST
                                      /api/complaints/:id/close

  Reports                             GET /api/reports/sales-pipeline,
                                      GET /api/reports/activities, GET
                                      /api/reports/quotations, GET
                                      /api/reports/complaints
  -----------------------------------------------------------------------

All list endpoints should support pagination and approved filters. Every
endpoint must apply authentication, permission checks, record-scope
checks, validation, and audit logging as appropriate.

## 8. Dashboards and reports

  -----------------------------------------------------------------------
  Role                                Dashboard KPIs / lists
  ----------------------------------- -----------------------------------
  Admin                               Total users, accounts, enquiries,
                                      opportunities, quotation value,
                                      complaint backlog, overdue tasks,
                                      audit/security events.

  Sales Manager                       Team pipeline value, opportunities
                                      by stage, win/loss, quotations
                                      pending approval, team activity,
                                      overdue follow-ups, forecast by
                                      expected close.

  Sales Executive                     My enquiries, my opportunities,
                                      next follow-ups, overdue tasks,
                                      quotations awaiting decision,
                                      recent activities.

  Service Executive                   Assigned open complaints, SLA
                                      due/overdue, priority distribution,
                                      waiting-for-customer cases,
                                      recently resolved cases.
  -----------------------------------------------------------------------

### 8.1 Required reports

-   Enquiry register with source, owner, status, age and conversion
    outcome.

-   Account/customer register with segment, owner, activity date and
    lifecycle status.

-   Opportunity pipeline with stage, amount, probability-weighted value,
    owner and expected close date.

-   Won/lost analysis by month, owner, source, segment and lost reason.

-   Follow-up and task report: due today, overdue, completed, owner and
    related record.

-   Quotation register:
    draft/submitted/approved/rejected/sent/accepted/expired, amount,
    discount and revision.

-   Complaint register: category, priority, status, assignee, age, SLA
    performance and resolution time. \## 9. Acceptance criteria

-   All four roles can sign in and see only their permitted modules and
    records.

-   A Sales Executive cannot approve their own quotation through UI or
    direct API calls.

-   A Sales Manager can approve/reject team quotations and rejection
    requires remarks.

-   An assigned Service Executive can update an assigned complaint but
    cannot access unrelated sales pipeline data.

-   Admin can configure masters and users without deleting historical
    transactional references.

-   Enquiry conversion creates/link records consistently and preserves
    source history.

-   Quotation totals are recalculated and validated by the backend;
    approved revisions remain unchanged.

-   Overdue tasks and complaint SLA alerts are generated without
    duplicate notifications.

-   Reports reconcile with the underlying filtered records and respect
    role scope.

-   Critical changes appear in audit history with actor and timestamp.

-   Database backup can be restored successfully in a test environment.
    \## 10. Recommended implementation sequence

  -----------------------------------------------------------------------
  Phase                   Build items             Completion checkpoint
  ----------------------- ----------------------- -----------------------
  1\. Foundation          PostgreSQL schema,      Users can sign in and
                          migrations, auth,       API authorization tests
                          users, four roles,      pass
                          permission middleware,  
                          audit base              

  2\. Masters             Teams, account types,   Admin can configure
                          industries, sources,    required dropdowns
                          stages, activities,     
                          priorities, products,   
                          complaint/SLA masters   

  3\. CRM core            Accounts, contacts,     Sales users can capture
                          enquiries, projects,    and follow up enquiries
                          activities, tasks,      
                          reminders               

  4\. Pipeline            Opportunities, stages,  Manager can monitor
                          assignment, pipeline    team pipeline
                          dashboard and reports   

  5\. Quotations          Catalogue, quotation    End-to-end quote
                          header/items,           approval works
                          calculations, approval, 
                          revision, PDF/export    

  6\. Service             Complaints, assignment, Service Executive can
                          updates, SLA reminders, manage complaint
                          resolution and closure  lifecycle

  7\. Quality and release Security tests, scope   Acceptance criteria
                          tests, performance,     signed off
                          backup/restore, UAT,    
                          deployment              
  -----------------------------------------------------------------------

## 11. Important implementation decisions to confirm

-   Business domain and exact product/service catalogue terminology.
-   Whether a customer can be created directly or only after enquiry
    qualification.
-   Whether projects are mandatory for opportunities and quotations.
-   Quotation tax jurisdiction, currency, discount limits, margin rules
    and approval thresholds.
-   Whether quotation approval is always Sales Manager, or Admin may
    approve as fallback.
-   Whether complaint closure needs Sales Manager approval or Service
    Executive can close after evidence/customer confirmation.
-   Complaint SLA calendar: working hours, holidays, pause conditions
    and escalation recipients.
-   Whether teams are single-level or hierarchical, and whether one user
    may belong to multiple teams.
-   File storage provider, email/WhatsApp notification channels and
    deployment environment. \## Appendix A --- Suggested first-release
    navigation

  -----------------------------------------------------------------------
  Main menu                           Submenus
  ----------------------------------- -----------------------------------
  Dashboard                           My Dashboard; Team Dashboard (Sales
                                      Manager); Admin Overview

  CRM                                 Accounts; Contacts; Enquiries;
                                      Projects; Opportunities

  Activities                          Activities; Tasks & Follow-ups;
                                      Calendar

  Sales                               Products/Services; Quotations;
                                      Quotation Approvals

  Service                             Complaints; Service Updates

  Reports                             Sales Reports; Activity Reports;
                                      Quotation Reports; Service Reports

  Administration                      Users & Roles; Teams; Masters;
                                      Organization Settings; Audit Logs
  -----------------------------------------------------------------------

## Appendix B --- Build principles

-   Keep the first release focused. Do not add extra roles or modules
    until a real operational requirement is approved.
-   Keep master values configurable, but avoid making every field
    configurable if it complicates validation.
-   Use a shared record-ownership policy: owner_user_id for sales
    records and assigned_to for tasks/complaints.
-   Use a consistent API response/error format and central error
    handling.
-   Write automated tests for permission boundaries and workflow
    transitions before adding advanced dashboards.
-   Use migrations and seed scripts; never manually edit production
    schema without a reviewed migration.

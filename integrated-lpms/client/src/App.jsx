import React, { lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useParams } from 'react-router-dom';
import { AuthProvider, useAuth } from './shared/AuthContext.jsx';
import { getDefaultRouteForRole } from './shared/navConfig.js';
import RequireRole from './shared/RequireRole.jsx';
import Login, { FullPageSpinner } from './shared/auth/Login.jsx';
import ForgotPassword from './shared/auth/ForgotPassword.jsx';
import ChangePassword from './shared/auth/ChangePassword.jsx';
import { ResetPassword, SetPassword } from './shared/auth/PasswordLinkPage.jsx';
import ProfilePage from './shared/ProfilePage.jsx';
import DevResetShortcut from './shared/DevResetShortcut.jsx';
import ResponsiveView from './mobile/components/ResponsiveView.jsx';
import { MAuthPageSkeleton } from './mobile/components/MobileSkeleton.jsx';

// Dedicated Mobile & Tablet Views (Code-Split via React.lazy — Zero Desktop Impact)
const MobileBootScreen = lazy(() => import('./mobile/modules/auth/MobileBootScreen.jsx'));
const MobileLogin = lazy(() => import('./mobile/modules/auth/MobileLogin.jsx'));
const MobileForgotPassword = lazy(() => import('./mobile/modules/auth/MobileForgotPassword.jsx'));
const MobileChangePassword = lazy(() => import('./mobile/modules/auth/MobileChangePassword.jsx'));
const MobileResetPassword = lazy(() =>
  import('./mobile/modules/auth/MobilePasswordLinkPage.jsx').then((m) => ({
    default: m.MobileResetPassword,
  }))
);
const MobileSetPassword = lazy(() =>
  import('./mobile/modules/auth/MobilePasswordLinkPage.jsx').then((m) => ({
    default: m.MobileSetPassword,
  }))
);
const MobileProfilePage = lazy(() => import('./mobile/modules/profile/MobileProfilePage.jsx'));
const MobileAcademicTermsPage = lazy(() => import('./mobile/modules/course-assignment/pages/MobileAcademicTermsPage.jsx'));
const MobileDepartmentsPage = lazy(() => import('./mobile/modules/course-assignment/pages/MobileDepartmentsPage.jsx'));
const MobileUniversityVmgoPage = lazy(() => import('./mobile/modules/course-assignment/pages/MobileUniversityVmgoPage.jsx'));
const MobileUserAccountsPage = lazy(() => import('./mobile/modules/course-assignment/pages/MobileUserAccountsPage.jsx'));
const MobileDeanFacultyPage = lazy(() => import('./mobile/modules/course-assignment/pages/MobileDeanFacultyPage.jsx'));
const MobileDeanProgramsPage = lazy(() => import('./mobile/modules/course-assignment/pages/MobileDeanProgramsPage.jsx'));
const MobileDepartmentVmgoPage = lazy(() => import('./mobile/modules/course-assignment/pages/MobileDepartmentVmgoPage.jsx'));
const MobileCourseOfferingsPage = lazy(() => import('./mobile/modules/course-assignment/pages/MobileCourseOfferingsPage.jsx'));
const MobileCourseAssignmentsPage = lazy(() => import('./mobile/modules/course-assignment/pages/MobileCourseAssignmentsPage.jsx'));
const MobileIndustryConsultantsPage = lazy(() => import('./mobile/modules/course-assignment/pages/MobileIndustryConsultantsPage.jsx'));
const MobileFacultyCompliancePage = lazy(() => import('./mobile/modules/course-assignment/pages/MobileFacultyCompliancePage.jsx'));
const MobileInstructorDashboardPage = lazy(() => import('./mobile/modules/composition/pages/MobileInstructorDashboardPage.jsx'));
const MobileAssignedCoursesPage = lazy(() => import('./mobile/modules/composition/pages/MobileAssignedCoursesPage.jsx'));
const MobileSyllabusPage = lazy(() => import('./mobile/modules/composition/pages/MobileSyllabusPage.jsx'));
const MobileWeeklyPlannerPage = lazy(() => import('./mobile/modules/composition/pages/MobileWeeklyPlannerPage.jsx'));
const MobileSubmissionsQueuePage = lazy(() => import('./mobile/modules/submissions/pages/MobileSubmissionsQueuePage.jsx'));
const MobileLearningPlanReviewPage = lazy(() => import('./mobile/modules/submissions/pages/MobileLearningPlanReviewPage.jsx'));
const MobileProgramDocumentsPage = lazy(() => import('./mobile/modules/submissions/pages/MobileProgramDocumentsPage.jsx'));
const MobileReferenceLibraryPage = lazy(() => import('./mobile/modules/library/pages/MobileReferenceLibraryPage.jsx'));
const MobileAddReferencePage = lazy(() => import('./mobile/modules/library/pages/MobileAddReferencePage.jsx'));
const MobileViewReferencePage = lazy(() => import('./mobile/modules/library/pages/MobileViewReferencePage.jsx'));
const MobileAssignedTosPage = lazy(() => import('./mobile/modules/tos/pages/MobileAssignedTosPage.jsx'));
const MobileReviewerTosPage = lazy(() => import('./mobile/modules/tos/pages/MobileReviewerTosPage.jsx'));
const MobileVpaaApprovedTosPage = lazy(() => import('./mobile/modules/tos/pages/MobileVpaaApprovedTosPage.jsx'));
const MobileTosWorkspacePage = lazy(() => import('./mobile/modules/tos/pages/MobileTosWorkspacePage.jsx'));
const MobileTosAttachmentViewerPage = lazy(() => import('./mobile/modules/tos/pages/MobileTosAttachmentViewerPage.jsx'));

// Module 1: Course Assignment Pages & Context
import { PeriodProvider } from './modules/course-assignment/services/period.jsx';
import DialogBackdrop from './modules/course-assignment/components/DialogBackdrop.jsx';
import AcademicTermsPage from './modules/course-assignment/AcademicTermsPage.jsx';
import DepartmentsPage from './modules/course-assignment/DepartmentsPage.jsx';
import UniversityVmgoPage from './modules/course-assignment/UniversityVmgoPage.jsx';
import UserAccountsPage from './modules/course-assignment/UserAccountsPage.jsx';
import DeanFacultyPage from './modules/course-assignment/DeanFacultyPage.jsx';
import DeanProgramsPage from './modules/course-assignment/DeanProgramsPage.jsx';
import DepartmentVisionMissionPage from './modules/course-assignment/DepartmentVisionMissionPage.jsx';
import CourseOfferingsPage from './modules/course-assignment/CourseOfferingsPage.jsx';
import CourseAssignmentsPage from './modules/course-assignment/CourseAssignmentsPage.jsx';
import IndustryConsultantsPage from './modules/course-assignment/IndustryConsultantsPage.jsx';
import FacultyCompliancePage from './modules/course-assignment/FacultyCompliancePage.jsx';

// Module 2: Learning Plan Composition Pages (100% PRESERVED PRIORITY MODULE)
import CompDashboard from './modules/composition/pages/Dashboard.jsx';
import CompAssignedCourses from './modules/composition/pages/AssignedCourses.jsx';
import CompSyllabus from './modules/composition/pages/Syllabus.jsx';
import CompTopicForm from './modules/composition/pages/TopicForm.jsx';
import CompTLAForm from './modules/composition/pages/TLAForm.jsx';
import CompReferenceForm from './modules/composition/pages/ReferenceForm.jsx';

// Module 3: Learning Plan Submissions Management Pages & Helpers
import SubmissionsQueuePage from './modules/submissions/SubmissionsQueuePage.jsx';
import LearningPlanReviewPage from './modules/submissions/LearningPlanReviewPage.jsx';
import ReferenceRepositoryPage from './modules/submissions/ReferenceRepositoryPage.jsx';
import ProgramDocumentsPage from './modules/submissions/ProgramDocumentsPage.jsx';
import SubApprovalCourses from './modules/submissions/pages/ApprovalCourses.jsx';
import SubAddReference from './modules/submissions/pages/lpsm/DirectorOfLibraries/AddReference.jsx';
import SubViewReference from './modules/submissions/pages/lpsm/DirectorOfLibraries/ViewReference.jsx';
import ResizeVeil from './modules/submissions/components/ResizeVeil.jsx';
import OverflowTooltip from './modules/submissions/components/OverflowTooltip.jsx';

// Module 4: Table of Specifications (TOS) Composition & Approval (Isolated)
import TosAssignedPage from './modules/tos-composition/pages/AssignedTOS.jsx';
import TosWorkspacePage from './modules/tos-composition/pages/TOS.jsx';
import TosProgramHeadPage from './modules/tos-composition/pages/ProgramHeadTOS.jsx';
import TosDeanPage from './modules/tos-composition/pages/DeanTOS.jsx';
import TosVpaaApprovedPage from './modules/tos-composition/pages/VpaaApprovedTosPage.jsx';
import TosAttachmentViewerPage from './modules/tos-composition/pages/AttachmentViewerPage.jsx';

function RoleHomeRedirect() {
  const { isAuthenticated, activeRole, loading } = useAuth();
  if (loading) {
    return (
      <ResponsiveView
        desktop={<FullPageSpinner />}
        mobile={<MobileBootScreen />}
        fallback={<MAuthPageSkeleton />}
      />
    );
  }
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <Navigate to={getDefaultRouteForRole(activeRole)} replace />;
}

function CompositionDeepLinkRedirect() {
  const { pcId, revNum, section } = useParams();
  const s = String(section || '').toLowerCase();
  const targetStatus = (s === 'returned' || s === 'revisions') ? 'returned' : (s === 'approved' ? 'approved' : 'draft');
  return <Navigate to={`/courses/${pcId}/${revNum || 1}/${targetStatus}`} replace />;
}

function CompositionScopeWrap({ children }) {
  return (
    <div
      className="lpms-composition-scope"
      style={{ width: '100vw', height: '100vh', overflow: 'auto', display: 'flex', flexDirection: 'column', background: '#F3F4F6' }}
    >
      {children}
    </div>
  );
}

export default function App() {
  return (
    <Router>
      <PeriodProvider>
        <AuthProvider>
          <DevResetShortcut />
          <DialogBackdrop />
          <ResizeVeil />
          <OverflowTooltip />
          <Routes>
          {/* Public & Auth */}
          <Route
            path="/login"
            element={
              <ResponsiveView
                desktop={<Login />}
                mobile={<MobileLogin />}
                fallback={<MAuthPageSkeleton />}
              />
            }
          />
          <Route
            path="/forgot-password"
            element={
              <ResponsiveView
                desktop={<ForgotPassword />}
                mobile={<MobileForgotPassword />}
                fallback={<MAuthPageSkeleton />}
              />
            }
          />
          <Route
            path="/reset-password"
            element={
              <ResponsiveView
                desktop={<ResetPassword />}
                mobile={<MobileResetPassword />}
                fallback={<MAuthPageSkeleton />}
              />
            }
          />
          <Route
            path="/set-password"
            element={
              <ResponsiveView
                desktop={<SetPassword />}
                mobile={<MobileSetPassword />}
                fallback={<MAuthPageSkeleton />}
              />
            }
          />
          <Route
            path="/change-password"
            element={
              <RequireRole>
                <ResponsiveView
                  desktop={<ChangePassword />}
                  mobile={<MobileChangePassword />}
                  fallback={<MAuthPageSkeleton />}
                />
              </RequireRole>
            }
          />
          <Route path="/" element={<RoleHomeRedirect />} />
          <Route
            path="/profile"
            element={
              <RequireRole>
                <ResponsiveView
                  desktop={<ProfilePage />}
                  mobile={<MobileProfilePage />}
                />
              </RequireRole>
            }
          />

          {/* ======================== VPAA ROUTES ======================== */}
          <Route
            path="/vpaa/academic-terms"
            element={
              <RequireRole allowedRoles={['VPAA']}>
                <ResponsiveView
                  desktop={<AcademicTermsPage />}
                  mobile={<MobileAcademicTermsPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/vpaa/departments"
            element={
              <RequireRole allowedRoles={['VPAA']}>
                <ResponsiveView
                  desktop={<DepartmentsPage />}
                  mobile={<MobileDepartmentsPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/vpaa/university-vmgo"
            element={
              <RequireRole allowedRoles={['VPAA']}>
                <ResponsiveView
                  desktop={<UniversityVmgoPage />}
                  mobile={<MobileUniversityVmgoPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/vpaa/approved-plans"
            element={
              <RequireRole allowedRoles={['VPAA']}>
                <ResponsiveView
                  desktop={<SubmissionsQueuePage mode="approved-only" />}
                  mobile={<MobileSubmissionsQueuePage mode="approved-only" />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/vpaa/approved-tos"
            element={
              <RequireRole allowedRoles={['VPAA']}>
                <ResponsiveView
                  desktop={<TosVpaaApprovedPage />}
                  mobile={<MobileVpaaApprovedTosPage />}
                />
              </RequireRole>
            }
          />
          {/* ======================== SYSTEM ADMIN (Superuser) ======================== */}
          <Route
            path="/admin/user-accounts"
            element={
              <RequireRole allowedRoles={['Superuser']}>
                <ResponsiveView
                  desktop={<UserAccountsPage />}
                  mobile={<MobileUserAccountsPage />}
                />
              </RequireRole>
            }
          />
          {/* Old address: the Superuser is moved to the new one; anyone else goes to their home page. */}
          <Route
            path="/vpaa/user-accounts"
            element={
              <RequireRole allowedRoles={['Superuser']}>
                <Navigate to="/admin/user-accounts" replace />
              </RequireRole>
            }
          />

          {/* ======================== DEAN ROUTES ======================== */}
          <Route
            path="/dean/faculty"
            element={
              <RequireRole allowedRoles={['Dean', 'VPAA']}>
                <ResponsiveView
                  desktop={<DeanFacultyPage />}
                  mobile={<MobileDeanFacultyPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/dean/programs"
            element={
              <RequireRole allowedRoles={['Dean', 'VPAA']}>
                <ResponsiveView
                  desktop={<DeanProgramsPage />}
                  mobile={<MobileDeanProgramsPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/dean/vision-mission"
            element={
              <RequireRole allowedRoles={['Dean', 'VPAA']}>
                <ResponsiveView
                  desktop={<DepartmentVisionMissionPage />}
                  mobile={<MobileDepartmentVmgoPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/dean/learning-plans"
            element={
              <RequireRole allowedRoles={['Dean', 'VPAA']}>
                <ResponsiveView
                  desktop={<SubmissionsQueuePage />}
                  mobile={<MobileSubmissionsQueuePage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/dean/user-accounts"
            element={
              <RequireRole allowedRoles={['Dean', 'Superuser']}>
                <ResponsiveView
                  desktop={<UserAccountsPage />}
                  mobile={<MobileUserAccountsPage />}
                />
              </RequireRole>
            }
          />

          {/* ==================== PROGRAM HEAD ROUTES ==================== */}
          <Route
            path="/program-head/course-offerings"
            element={
              <RequireRole allowedRoles={['Program Head', 'Dean', 'VPAA']}>
                <ResponsiveView
                  desktop={<CourseOfferingsPage />}
                  mobile={<MobileCourseOfferingsPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/program-head/course-assignments"
            element={
              <RequireRole allowedRoles={['Program Head', 'Dean', 'VPAA']}>
                <ResponsiveView
                  desktop={<CourseAssignmentsPage />}
                  mobile={<MobileCourseAssignmentsPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/program-head/course-assignment"
            element={
              <RequireRole allowedRoles={['Program Head', 'Dean', 'VPAA']}>
                <ResponsiveView
                  desktop={<CourseAssignmentsPage />}
                  mobile={<MobileCourseAssignmentsPage />}
                />
              </RequireRole>
            }
          />
          {/* Faculty Compliance: the Program Head issues NTEs; the Dean views it. */}
          {['/program-head/faculty-compliance', '/dean/faculty-compliance'].map((p) => (
            <Route
              key={p}
              path={p}
              element={
                <RequireRole allowedRoles={['Program Head', 'Dean']}>
                  <ResponsiveView
                    desktop={<FacultyCompliancePage />}
                    mobile={<MobileFacultyCompliancePage />}
                  />
                </RequireRole>
              }
            />
          ))}
          <Route
            path="/program-head/industry-consultants"
            element={
              <RequireRole allowedRoles={['Program Head', 'Dean', 'VPAA']}>
                <ResponsiveView
                  desktop={<IndustryConsultantsPage />}
                  mobile={<MobileIndustryConsultantsPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/program-head/program-documents"
            element={
              <RequireRole allowedRoles={['Program Head', 'Dean', 'VPAA']}>
                <ResponsiveView
                  desktop={<ProgramDocumentsPage />}
                  mobile={<MobileProgramDocumentsPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/program-head/learning-plans"
            element={
              <RequireRole allowedRoles={['Program Head', 'Dean', 'VPAA']}>
                <ResponsiveView
                  desktop={<SubmissionsQueuePage />}
                  mobile={<MobileSubmissionsQueuePage />}
                />
              </RequireRole>
            }
          />

          {/* =============== DIRECTOR OF LIBRARIES ROUTES ================ */}
          <Route
            path="/library/dashboard"
            element={<Navigate to="/library/references" replace />}
          />
          <Route
            path="/library/references"
            element={
              <RequireRole allowedRoles={['Director of Libraries', 'VPAA']}>
                <ResponsiveView
                  desktop={<ReferenceRepositoryPage />}
                  mobile={<MobileReferenceLibraryPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/library/learning-plans"
            element={
              <RequireRole allowedRoles={['Director of Libraries', 'VPAA']}>
                <ResponsiveView
                  desktop={<SubmissionsQueuePage />}
                  mobile={<MobileSubmissionsQueuePage />}
                />
              </RequireRole>
            }
          />

          {/* ================ INDUSTRY CONSULTANT ROUTES ================= */}
          <Route
            path="/consultant/learning-plans"
            element={
              <RequireRole allowedRoles={['Industry Consultant', 'Program Head', 'Dean', 'VPAA']}>
                <ResponsiveView
                  desktop={<SubmissionsQueuePage mode="approved-only" />}
                  mobile={<MobileSubmissionsQueuePage mode="approved-only" />}
                />
              </RequireRole>
            }
          />

          {/* ============= UNIFIED SUBMISSIONS REVIEW ROUTE ============== */}
          <Route
            path="/submissions/review/:pcId"
            element={
              <RequireRole>
                <ResponsiveView
                  desktop={<LearningPlanReviewPage />}
                  mobile={<MobileLearningPlanReviewPage />}
                />
              </RequireRole>
            }
          />

          {/* ==== VERBATIM SUBMISSIONS INTERNAL /role/* SUB-ROUTES ==== */}
          <Route
            path="/role/director-of-libraries/dashboard"
            element={<Navigate to="/library/references" replace />}
          />
          <Route
            path="/role/director-of-libraries/reference-library"
            element={
              <RequireRole allowedRoles={['Director of Libraries', 'VPAA']}>
                <ResponsiveView
                  desktop={<ReferenceRepositoryPage />}
                  mobile={<MobileReferenceLibraryPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/role/director-of-libraries/add-reference"
            element={
              <RequireRole allowedRoles={['Director of Libraries', 'VPAA']}>
                <ResponsiveView
                  desktop={<SubAddReference />}
                  mobile={<MobileAddReferencePage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/role/director-of-libraries/view-reference/:refId"
            element={
              <RequireRole allowedRoles={['Director of Libraries', 'VPAA']}>
                <ResponsiveView
                  desktop={<SubViewReference />}
                  mobile={<MobileViewReferencePage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/role/director-of-libraries/edit-reference/:refId"
            element={
              <RequireRole allowedRoles={['Director of Libraries', 'VPAA']}>
                <ResponsiveView
                  desktop={<SubAddReference />}
                  mobile={<MobileAddReferencePage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/role/director-of-libraries"
            element={
              <RequireRole allowedRoles={['Director of Libraries', 'VPAA']}>
                <ResponsiveView
                  desktop={<SubmissionsQueuePage roleOverride="Director of Libraries" />}
                  mobile={<MobileSubmissionsQueuePage roleOverride="Director of Libraries" />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/role/program-head/program-documents"
            element={
              <RequireRole allowedRoles={['Program Head', 'Dean', 'VPAA']}>
                <ResponsiveView
                  desktop={<ProgramDocumentsPage />}
                  mobile={<MobileProgramDocumentsPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/role/program-head/coaep"
            element={<Navigate to="/program-head/program-documents?tab=coaep" replace />}
          />
          <Route
            path="/role/program-head/co-po-alignment"
            element={<Navigate to="/program-head/program-documents?tab=course" replace />}
          />
          <Route
            path="/role/program-head/po-peo-alignment"
            element={<Navigate to="/program-head/program-documents?tab=program" replace />}
          />
          <Route
            path="/role/program-head/outcomes-alignment"
            element={<Navigate to="/program-head/program-documents?tab=program" replace />}
          />
          <Route
            path="/role/program-head/course-assignment"
            element={
              <RequireRole allowedRoles={['Program Head', 'Dean', 'VPAA']}>
                <ResponsiveView
                  desktop={<CourseAssignmentsPage />}
                  mobile={<MobileCourseAssignmentsPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/role/program-head"
            element={
              <RequireRole allowedRoles={['Program Head', 'Dean', 'VPAA']}>
                <ResponsiveView
                  desktop={<SubmissionsQueuePage roleOverride="Program Head" />}
                  mobile={<MobileSubmissionsQueuePage roleOverride="Program Head" />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/role/dean"
            element={
              <RequireRole allowedRoles={['Dean', 'VPAA']}>
                <ResponsiveView
                  desktop={<SubmissionsQueuePage roleOverride="Dean" />}
                  mobile={<MobileSubmissionsQueuePage roleOverride="Dean" />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/role/vpaa"
            element={
              <RequireRole allowedRoles={['VPAA']}>
                <ResponsiveView
                  desktop={<SubmissionsQueuePage roleOverride="VPAA" />}
                  mobile={<MobileSubmissionsQueuePage roleOverride="VPAA" />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/role/industry-consultant"
            element={
              <RequireRole allowedRoles={['Industry Consultant', 'Program Head', 'Dean', 'VPAA']}>
                <ResponsiveView
                  desktop={<SubmissionsQueuePage roleOverride="Industry Consultant" />}
                  mobile={<MobileSubmissionsQueuePage roleOverride="Industry Consultant" />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/role/:approver/approval-course-table"
            element={
              <RequireRole>
                <ResponsiveView
                  desktop={<SubApprovalCourses />}
                  mobile={<MobileSubmissionsQueuePage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/role/:approver/courses/:code"
            element={
              <RequireRole>
                <ResponsiveView
                  desktop={<LearningPlanReviewPage />}
                  mobile={<MobileLearningPlanReviewPage />}
                />
              </RequireRole>
            }
          />

          {/* ======= INSTRUCTOR / MODULE 2 COMPOSITION (100% PRESERVED) =======
              Composing a learning plan is the Instructor's job only. Program Heads,
              Deans and the Library review plans on Learning Plan Approval. */}
          <Route
            path="/instructor/dashboard"
            element={
              <RequireRole allowedRoles={['Instructor']}>
                <ResponsiveView
                  desktop={<CompDashboard />}
                  mobile={<MobileInstructorDashboardPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/dashboard"
            element={
              <RequireRole allowedRoles={['Instructor']}>
                <ResponsiveView
                  desktop={<CompDashboard />}
                  mobile={<MobileInstructorDashboardPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/instructor/assigned-courses"
            element={
              <RequireRole allowedRoles={['Instructor']}>
                <ResponsiveView
                  desktop={<CompAssignedCourses />}
                  mobile={<MobileAssignedCoursesPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/assigned-courses"
            element={
              <RequireRole allowedRoles={['Instructor']}>
                <ResponsiveView
                  desktop={<CompAssignedCourses />}
                  mobile={<MobileAssignedCoursesPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/courses"
            element={
              <RequireRole allowedRoles={['Instructor']}>
                <ResponsiveView
                  desktop={<CompAssignedCourses />}
                  mobile={<MobileAssignedCoursesPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/courses/:pcId/:revNum/:status"
            element={
              <RequireRole allowedRoles={['Instructor']}>
                <ResponsiveView
                  desktop={<CompSyllabus />}
                  mobile={<MobileSyllabusPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/composition/course/:pcId/:revNum/:section"
            element={
              <RequireRole allowedRoles={['Instructor']}>
                <CompositionDeepLinkRedirect />
              </RequireRole>
            }
          />
          <Route
            path="/topics/form/:iloId/:status"
            element={
              <RequireRole allowedRoles={['Instructor']}>
                <ResponsiveView
                  desktop={<CompTopicForm />}
                  mobile={<MobileWeeklyPlannerPage defaultTab="topics" />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/tlas/form/:iloId/:status"
            element={
              <RequireRole allowedRoles={['Instructor']}>
                <ResponsiveView
                  desktop={
                    <CompositionScopeWrap>
                      <CompTLAForm />
                    </CompositionScopeWrap>
                  }
                  mobile={<MobileWeeklyPlannerPage defaultTab="tlas" />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/references/form/:iloId/:status"
            element={
              <RequireRole allowedRoles={['Instructor']}>
                <ResponsiveView
                  desktop={
                    <CompositionScopeWrap>
                      <CompReferenceForm />
                    </CompositionScopeWrap>
                  }
                  mobile={<MobileWeeklyPlannerPage defaultTab="references" />}
                />
              </RequireRole>
            }
          />

          {/* ========== MODULE 4: TABLE OF SPECIFICATIONS (TOS) ========== */}
          <Route
            path="/instructor/assigned-tos"
            element={
              <RequireRole allowedRoles={['Instructor']}>
                <ResponsiveView
                  desktop={<TosAssignedPage />}
                  mobile={<MobileAssignedTosPage />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/instructor/tos/:pcOfferingId"
            element={
              <RequireRole allowedRoles={['Instructor']}>
                <ResponsiveView
                  desktop={<TosWorkspacePage role="instructor" />}
                  mobile={<MobileTosWorkspacePage mode="instructor" />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/program-head/tos"
            element={
              <RequireRole allowedRoles={['Program Head']}>
                <ResponsiveView
                  desktop={<TosProgramHeadPage />}
                  mobile={<MobileReviewerTosPage reviewerTier="program_head" />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/program-head/tos/:pcOfferingId"
            element={
              <RequireRole allowedRoles={['Program Head']}>
                <ResponsiveView
                  desktop={<TosWorkspacePage role="program-head" />}
                  mobile={<MobileTosWorkspacePage mode="program_head" />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/dean/tos"
            element={
              <RequireRole allowedRoles={['Dean']}>
                <ResponsiveView
                  desktop={<TosDeanPage />}
                  mobile={<MobileReviewerTosPage reviewerTier="dean" />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/dean/tos/:pcOfferingId"
            element={
              <RequireRole allowedRoles={['Dean']}>
                <ResponsiveView
                  desktop={<TosWorkspacePage role="dean" />}
                  mobile={<MobileTosWorkspacePage mode="dean" />}
                />
              </RequireRole>
            }
          />
          <Route
            path="/tos/preview-attachment"
            element={
              <RequireRole>
                <ResponsiveView
                  desktop={<TosAttachmentViewerPage />}
                  mobile={<MobileTosAttachmentViewerPage />}
                />
              </RequireRole>
            }
          />

          {/* Catch-all fallback */}
          <Route path="*" element={<RoleHomeRedirect />} />
          </Routes>
        </AuthProvider>
      </PeriodProvider>
    </Router>
  );
}

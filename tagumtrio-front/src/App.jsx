import { Suspense, lazy } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { DialogProvider } from './context/dialog-context'
import AppDataProvider from './context/app-data-provider'
import LeadmanLayout from './roles/leadman/layout/LeadmanLayout'
import MainLayout from './shared/layout/MainLayout'
import EmployeeLayout from './roles/employee/layout/EmployeeLayout'
import ProfileViewerProvider from './shared/profile/ProfileViewerProvider'
import ErrorBoundary from './shared/ui/ErrorBoundary'

const Login = lazy(() => import('./pages/Login'))
const Landing = lazy(() => import('./pages/Landing'))
const RoleDashboard = lazy(() => import('./pages/RoleDashboard'))
const LeadmanDashboard = lazy(() => import('./roles/leadman/pages/LeadmanDashboard'))
const LeadmanIncomingReports = lazy(() => import('./roles/leadman/pages/LeadmanIncomingReports'))
const LeadmanWorkers = lazy(() => import('./roles/leadman/pages/LeadmanWorkers'))
const ProductionDashboard = lazy(() => import('./roles/production/pages/ProductionDashboard'))
const ProductionCompiledReports = lazy(() => import('./roles/production/pages/ProductionCompiledReports'))
const ProductionConsolidatedReports = lazy(() => import('./roles/production/pages/ProductionConsolidatedReports'))
const ProductionReturnedReports = lazy(() => import('./roles/production/pages/ProductionReturnedReports'))
// GMOversight removed — GMOverview will be the main GM entry
const HRCreateAccount = lazy(() => import('./roles/hr/pages/HRCreateAccount'))
const HREmployeeDirectory = lazy(() => import('./roles/hr/pages/EmployeeDirectory'))
const HRPayslipDeductions = lazy(() => import('./roles/hr/pages/PayslipDeductions'))
const GMEmployeeManagement = lazy(() => import('./roles/gm/pages/EmployeeManagement'))
const GMAnnouncements = lazy(() => import('./roles/gm/pages/Announcements'))
const GMRateManagement = lazy(() => import('./roles/gm/pages/RateManagement'))
const GMOverview = lazy(() => import('./roles/gm/pages/GMOverview'))
const Announcements = lazy(() => import('./shared/pages/Announcements'))
const MyLeaves = lazy(() => import('./roles/employee/pages/MyLeaves'))
const MyPayslips = lazy(() => import('./roles/employee/pages/MyPayslips'))
const ViewPayslip = lazy(() => import('./roles/employee/pages/ViewPayslip'))
const Requests = lazy(() => import('./shared/pages/Requests'))
const Settings = lazy(() => import('./shared/pages/Settings'))
const ReportHistory = lazy(() => import('./shared/pages/ReportHistory'))
const Notifications = lazy(() => import('./shared/pages/Notifications'))

function RouteLoadingFallback() {
  return <div className="p-6 text-sm text-slate-500">Loading...</div>
}

export default function App() {
  // Outermost boundary: an error in a provider (above the per-layout
  // boundaries) shows a message and Reload button instead of a blank page.
  return (
    <ErrorBoundary fullPage title="Something went wrong">
    <AuthProvider>
      <DialogProvider>
        <AppDataProvider>
          <ProfileViewerProvider>
          <BrowserRouter>
            <Suspense fallback={<RouteLoadingFallback />}>
              <Routes>
                <Route path="/login" element={<Login />} />
                <Route path="/" element={<Landing />} />

                <Route path="/app/portal/*" element={<EmployeeLayout />}>
                  {/* Announcements is the employee home page; the old path redirects there. */}
                  <Route index element={<Announcements />} />
                  <Route path="announcements" element={<Navigate to="/app/portal" replace />} />
                  <Route path="leaves" element={<MyLeaves />} />
                  <Route path="payslips" element={<MyPayslips />} />
                  <Route path="payslips/:id" element={<ViewPayslip />} />
                  <Route path="history" element={<ReportHistory />} />
                  <Route path="notifications" element={<Notifications />} />
                  <Route path="settings" element={<Settings />} />
                  <Route path="*" element={<Navigate to="/app/portal" replace />} />
                </Route>

                <Route path="/app/*" element={<MainLayout />}>
                  <Route index element={<RoleDashboard />} />
                  <Route path="dashboard" element={<RoleDashboard />} />

                  <Route path="production" element={<ProductionDashboard />} />
                  <Route path="production/compiled" element={<ProductionCompiledReports />} />
                  <Route path="production/consolidated" element={<ProductionConsolidatedReports />} />
                  <Route path="production/returned" element={<ProductionReturnedReports />} />

                  <Route path="hr" element={<Navigate to="/app/hr/employees" replace />} />
                  <Route path="hr/create-account" element={<HRCreateAccount />} />
                  <Route path="hr/employees" element={<HREmployeeDirectory />} />
                  <Route path="hr/deductions" element={<HRPayslipDeductions />} />
                  <Route path="gm/employees" element={<GMEmployeeManagement />} />
                  <Route path="gm/announcements" element={<GMAnnouncements />} />
                  <Route path="gm/rates" element={<GMRateManagement />} />
                  <Route path="gm" element={<GMOverview />} />
                  <Route path="gm/overview" element={<GMOverview />} />
                  <Route path="requests" element={<Requests />} />
                  <Route path="history" element={<ReportHistory />} />
                  <Route path="announcements" element={<Announcements />} />
                  <Route path="notifications" element={<Notifications />} />
                  <Route path="settings" element={<Settings />} />
                  <Route path="*" element={<Navigate to="" replace />} />
                </Route>

                <Route path="/app/leadman/*" element={<LeadmanLayout />}>
                  <Route index element={<LeadmanDashboard />} />
                  <Route path="reports" element={<LeadmanIncomingReports />} />
                  <Route path="workers" element={<LeadmanWorkers />} />
                  {/* Daily Report was merged into Create Report; keep old links working. */}
                  <Route path="report" element={<Navigate to="/app/leadman" replace />} />
                  <Route path="history" element={<ReportHistory />} />
                  <Route path="announcements" element={<Announcements />} />
                  <Route path="notifications" element={<Notifications />} />
                  <Route path="settings" element={<Settings />} />
                  <Route path="*" element={<Navigate to="/app/leadman" replace />} />
                </Route>

                <Route path="/dashboard" element={<Navigate to="/app/dashboard" replace />} />
                <Route path="/production" element={<Navigate to="/app/production" replace />} />
                <Route path="/employees" element={<Navigate to="/app/gm/employees" replace />} />
                <Route path="/requests" element={<Navigate to="/app/requests" replace />} />
                <Route path="/portal" element={<Navigate to="/app/portal" replace />} />
                <Route path="/portal/leaves" element={<Navigate to="/app/portal/leaves" replace />} />
                <Route path="/portal/payslips" element={<Navigate to="/app/portal/payslips" replace />} />

                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
          </ProfileViewerProvider>
        </AppDataProvider>
      </DialogProvider>
    </AuthProvider>
    </ErrorBoundary>
  )
}
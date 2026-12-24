import { Component, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Shell } from "./components/Shell";
import { LeadList } from "./components/LeadList";
import { LeadPage } from "./components/LeadPage";
import { Reports } from "./components/Reports";
import { AllViewsPage, ContactsPage, HelpPage, SettingsPage } from "./components/Pages";
import { TasksPage } from "./components/TasksPage";
import { AllClaimsPage } from "./components/AllClaimsPage";
import { CalendarPage } from "./components/CalendarPage";
import { PowerDialerPage } from "./components/PowerDialerPage";
import { SignIn } from "./components/SignIn";
import { NewVersionBar } from "./components/NewVersionBar";
import { CrmProvider, useCrm } from "./state/CrmContext";
import { TeamProvider } from "./state/TeamContext";

class AppError extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="p-8">
          <h1 className="text-lg font-semibold">Something Went Wrong</h1>
          <p className="mt-2 text-slate-600">{this.state.error.message}</p>
        </div>
      );
    }
    return this.props.children;
  }
}

function Gate() {
  const { state } = useCrm();
  if (!state.session.signedInAs) {
    return <SignIn />;
  }
  return (
    <>
      <Routes>
      <Route element={<Shell />}>
        <Route index element={<Navigate to="/calendar" replace />} />
        <Route path="dialer" element={<PowerDialerPage />} />
        <Route path="power-dialer" element={<Navigate to="/dialer" replace />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="inbox" element={<LeadList listKey="inbox" />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="leads" element={<LeadList listKey="leads" />} />
        <Route path="leads/:leadId" element={<LeadPage />} />
        <Route path="views" element={<AllViewsPage />} />
        <Route path="views/:viewId" element={<LeadList />} />
        <Route path="opportunities" element={<Navigate to="/calendar" replace />} />
        <Route path="contacts" element={<ContactsPage />} />
        <Route path="activities" element={<Navigate to="/calendar" replace />} />
        <Route path="conversations" element={<Navigate to="/calendar" replace />} />
        <Route path="workflows" element={<Navigate to="/calendar" replace />} />
        <Route path="reports" element={<Reports />} />
        <Route path="claims" element={<AllClaimsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="help" element={<HelpPage />} />
        <Route path="*" element={<Navigate to="/calendar" replace />} />
      </Route>
      </Routes>
    </>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <CrmProvider>
        <TeamProvider>
          <AppError>
            <Gate />
            <NewVersionBar />
          </AppError>
        </TeamProvider>
      </CrmProvider>
    </BrowserRouter>
  );
}

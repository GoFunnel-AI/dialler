import { Component, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Shell } from "./components/Shell";
import { LeadList } from "./components/LeadList";
import { LeadPage } from "./components/LeadPage";
import { Reports } from "./components/Reports";
import { AllViewsPage, ContactsPage, HelpPage, SettingsPage } from "./components/Pages";
import { Dialer } from "./components/Dialer";
import { CalendarPage } from "./components/CalendarPage";
import { TeamChatPage } from "./components/TeamChatPage";
import { SignIn } from "./components/SignIn";
import { Celebration } from "./components/Celebration";
import { SetterSummit } from "./components/SetterSummit";
import { CrmProvider, useCrm } from "./state/CrmContext";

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
  const { state, needsReauth } = useCrm();
  if (!state.session.signedInAs) {
    return <SignIn reason={needsReauth ? "Signed out after 30 minutes with no dialing. Verify to continue." : undefined} />;
  }
  return (
    <>
      <Celebration />
      <SetterSummit />
      <Routes>
      <Route element={<Shell />}>
        <Route index element={<Navigate to="/calendar" replace />} />
        <Route path="dialer" element={<Dialer />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="chat" element={<TeamChatPage />} />
        <Route path="chat/:conversationId" element={<TeamChatPage />} />
        <Route path="inbox" element={<LeadList listKey="inbox" />} />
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
        <AppError>
          <Gate />
        </AppError>
      </CrmProvider>
    </BrowserRouter>
  );
}

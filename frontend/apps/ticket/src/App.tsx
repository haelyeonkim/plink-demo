import RequireAdmin from '@shared/components/RequireAdmin';
import { AuthProvider } from '@shared/auth';
import { AppScope } from '@shared/scope';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Header from '@shared/components/Header';
import { Tracker } from '@shared/track';
import { DocumentTitle } from '@shared/title';
import Footer from '@shared/components/Footer';
import TicketPage from './components/TicketPage';
import GateScanner from './components/GateScanner';
import GateSetup from './components/GateSetup';
import BoothManager from './components/BoothManager';
import TicketAdmin from './components/TicketAdmin';
import SessionCreate from './components/SessionCreate';
import Login from '@shared/components/Login';
import NotFound from '@shared/components/NotFound';

/** The console list used to be /tickets/admin. */
function ToConsole() {
  const { search } = useLocation();
  return <Navigate to={`/tickets${search}`} replace />;
}

/** Everything under /tickets: the holder's ticket, the gate terminal and the organiser console. */
export default function App() {
  return (
    <AppScope value="ticket">
    <AuthProvider>
    <BrowserRouter>
      <Tracker app="ticket" />
      <DocumentTitle />
      <Header />
      <main>
        <Routes>
          {/* The tool opens on its console; one event keeps its /tickets/admin/{id} address. */}
          <Route path="/tickets" element={<RequireAdmin scope="canTickets"><TicketAdmin /></RequireAdmin>} />
          <Route path="/tickets/login" element={<Login />} />
          <Route path="/tickets/gate" element={<GateScanner />} />
          <Route path="/tickets/gate/:setupToken" element={<GateSetup />} />
          {/* A booth manager's link: one booth's console, behind the manager's passkey. */}
          <Route path="/tickets/booth/:token" element={<BoothManager />} />
          <Route path="/tickets/admin" element={<ToConsole />} />
          <Route path="/tickets/admin/:sessionId"
            element={<RequireAdmin scope="canTickets"><TicketAdmin /></RequireAdmin>} />
          <Route path="/tickets/sessions/new" element={<RequireAdmin scope="canTickets"><SessionCreate /></RequireAdmin>} />
          <Route path="/tickets/:sessionId/:token" element={<TicketPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <Footer />
    </BrowserRouter>
    </AuthProvider>
    </AppScope>
  );
}

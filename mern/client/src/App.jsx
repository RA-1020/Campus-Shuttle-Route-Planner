import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import { StatusPanel } from './components/ui.jsx';
import { useAuth } from './context/AuthContext.jsx';
import AdminPage from './pages/AdminPage.jsx';
import AlertsPage from './pages/AlertsPage.jsx';
import AuthPage from './pages/AuthPage.jsx';
import SeatsPage from './pages/SeatsPage.jsx';
import LivePage from './pages/LivePage.jsx';
import DriverPage from './pages/DriverPage.jsx';
import DeparturesPage from './pages/DeparturesPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import PlanPage from './pages/PlanPage.jsx';
import RoutesPage from './pages/RoutesPage.jsx';
import TripsPage from './pages/TripsPage.jsx';

// Role pages: signed-out users go to sign in, everyone else sees a 403 message.
function RoleOnly({ role, children }) {
  const { user, status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <section className="section"><div className="container"><StatusPanel kind="loading" title="Checking your account…" /></div></section>;
  if (!user) return <Navigate to="/signin" replace state={{ from: location.pathname }} />;
  if (user.role !== role) {
    return (
      <section className="section page"><div className="container narrow">
        <StatusPanel kind="error" title={role === 'admin' ? 'Only the shuttle office can see this.' : 'Only drivers can see this.'} text={`Your account is a ${user.role} account.`} />
      </div></section>
    );
  }
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<PlanPage />} />
        <Route path="departures" element={<DeparturesPage />} />
        <Route path="routes" element={<RoutesPage />} />
        <Route path="live" element={<LivePage />} />
        <Route path="seats" element={<SeatsPage />} />
        <Route path="crowding" element={<Navigate to="/seats" replace />} />
        <Route path="driver" element={<RoleOnly role="driver"><DriverPage /></RoleOnly>} />
        <Route path="alerts" element={<AlertsPage />} />
        <Route path="trips" element={<TripsPage />} />
        <Route path="admin" element={<RoleOnly role="admin"><AdminPage /></RoleOnly>} />
        <Route path="signin" element={<AuthPage mode="signin" />} />
        <Route path="register" element={<AuthPage mode="register" />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

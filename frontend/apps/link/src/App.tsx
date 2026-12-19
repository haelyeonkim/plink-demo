import AdminArtworkRequests from './components/ArtworkRequests';
import RequireAdmin from '@shared/components/RequireAdmin';
import { AuthProvider } from '@shared/auth';
import { AppScope, SITE_HOME, useBrand } from '@shared/scope';
import { useEffect } from 'react';
import Login from '@shared/components/Login';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import Header from '@shared/components/Header';
import ToolMain from './components/ToolMain';
import LinkAdmin from './components/LinkAdmin';
import LinkCreate from './components/LinkCreate';
import ContentCreate from './components/ContentCreate';
import ContentList from './components/ContentList';
import AdminConsole from './components/AdminConsole';
import AdminArtworkList from './components/AdminArtworkList';
import AccessLink from './components/AccessLink';
import Guide from './components/Guide';
import InviteAdmin from './components/InviteAdmin';
import InviteEdit from './components/InviteEdit';
import AccessInvite from './components/AccessInvite';
import TicketGuide from './components/TicketGuide';
import Footer from '@shared/components/Footer';
import { Tracker } from '@shared/track';
import { DocumentTitle } from '@shared/title';
import DataLayout from './components/data/DataLayout';
import DataOverview from './components/data/DataOverview';
import DataExplore from './components/data/DataExplore';
import DataExports from './components/data/DataExports';
import DataExportNew from './components/data/DataExportNew';
import ExportRecipient from './components/ExportRecipient';
import Privacy from './components/Privacy';
import NotFound from '@shared/components/NotFound';

/** Old per-link bookmarks still open the link, now inside the console's list tab. */
function LegacyLinkDetail() {
  const { id } = useParams<{ id: string }>();
  return <Navigate to={`/links/${id}?tab=issue`} replace />;
}

/** Preserve bookmarks from the first combined list/editor screen. */
function LegacyContentCreate() {
  const [params] = useSearchParams();
  const id = Number(params.get('id')) || null;
  return <Navigate to={id ? `/links/contents/${id}/edit` : '/links/contents/new'} replace />;
}

/** Names the page's tool on <html> (data-brand), so each tool's identity can dress the whole page. */
function BrandMark() {
  const brand = useBrand().key;
  useEffect(() => { document.documentElement.dataset.brand = brand; }, [brand]);
  return null;
}

/** Addresses from before contents moved under /links. */
function Moved({ to }: { to: (params: Record<string, string | undefined>) => string }) {
  const params = useParams();
  const { search } = useLocation();
  return <Navigate to={to(params) + search} replace />;
}

export default function App() {
  return (
    <AppScope value="link">
    <AuthProvider>
    <BrowserRouter>
      <Tracker app="link" />
      <BrandMark />
      <DocumentTitle />
      <Header />
      <main>
        <Routes>
          {/* Each tool has its own front door, at temporary addresses until each has a domain.
              The server already redirects /; this covers a navigation inside the app. */}
          <Route path="/" element={<Moved to={() => SITE_HOME} />} />
          <Route path="/linkmain" element={<ToolMain tool="link" />} />
          <Route path="/ticketmain" element={<ToolMain tool="ticket" />} />
          {/* What belongs to the site rather than to either tool. */}
          <Route path="/admin" element={<RequireAdmin scope="canAccounts"><AdminConsole /></RequireAdmin>} />
          {/* Service logs, statistics and the files sent to organisers. */}
          <Route path="/admin/data" element={<RequireAdmin scope="canAccounts"><DataLayout /></RequireAdmin>}>
            <Route index element={<DataOverview />} />
            {/* The raw log - addresses, devices, requests - is for developers alone. */}
            <Route path="logs" element={<RequireAdmin scope="canDevelop"><DataExplore /></RequireAdmin>} />
            <Route path="exports" element={<DataExports />} />
          </Route>
          <Route path="/admin/data/exports/new" element={<RequireAdmin scope="canAccounts"><DataExportNew /></RequireAdmin>} />
          <Route path="/admin/artworks" element={<RequireAdmin scope="canAccounts"><AdminArtworkList /></RequireAdmin>} />
          <Route path="/linkguide" element={<Guide />} />
          <Route path="/ticketguide" element={<TicketGuide />} />
          {/* The one guide both tools used to share. */}
          <Route path="/guide" element={<Moved to={() => '/ticketguide'} />} />
          <Route path="/login" element={<Login />} />
          <Route path="/privacy" element={<Privacy />} />
          {/* The link tool opens on its console, like the ticket tool under /tickets. */}
          <Route path="/links" element={<RequireAdmin scope="canLinks"><LinkAdmin /></RequireAdmin>} />
          <Route path="/links/requests" element={<RequireAdmin><AdminArtworkRequests /></RequireAdmin>} />
          <Route path="/links/invites" element={<RequireAdmin scope="canLinks"><InviteAdmin /></RequireAdmin>} />
          <Route path="/links/invites/new" element={<RequireAdmin scope="canLinks"><InviteEdit /></RequireAdmin>} />
          <Route path="/links/invites/:inviteId/edit" element={<RequireAdmin scope="canLinks"><InviteEdit /></RequireAdmin>} />
          <Route path="/links/login" element={<Login />} />
          <Route path="/links/new" element={<RequireAdmin scope="canLinks"><LinkCreate /></RequireAdmin>} />
          <Route path="/links/contents" element={<RequireAdmin scope="canLinks"><ContentList /></RequireAdmin>} />
          <Route path="/links/contents/new" element={<RequireAdmin scope="canLinks"><ContentCreate /></RequireAdmin>} />
          <Route path="/links/contents/:contentId/edit" element={<RequireAdmin scope="canLinks"><ContentCreate /></RequireAdmin>} />
          {/* One link, at its own address, so it can be linked to and come back to. */}
          <Route path="/links/:linkId" element={<RequireAdmin scope="canLinks"><LinkAdmin /></RequireAdmin>} />
          {/* What a recipient opens: issued addresses never move. /s/{issuer}/{code} is namespaced. */}
          <Route path="/s/:shortCode" element={<AccessLink />} />
          <Route path="/i/:code" element={<AccessInvite />} />
          <Route path="/i/:slug/:code" element={<AccessInvite />} />
          <Route path="/s/:slug/:shortCode" element={<AccessLink />} />
          {/* An organiser's contact opens the data sent to them; no account. */}
          <Route path="/x/:token" element={<ExportRecipient />} />
          {/* Older addresses. */}
          <Route path="/links/admin" element={<Moved to={() => '/links'} />} />
          <Route path="/links/admin/:linkId" element={<Moved to={p => `/links/${p.linkId}`} />} />
          <Route path="/contents" element={<Moved to={() => '/links/contents'} />} />
          <Route path="/contents/new" element={<Moved to={() => '/links/contents/new'} />} />
          <Route path="/contents/:contentId/edit" element={<Moved to={p => `/links/contents/${p.contentId}/edit`} />} />
          <Route path="/content/create" element={<LegacyContentCreate />} />
          <Route path="/accounts" element={<Navigate to="/admin" replace />} />
          <Route path="/create" element={<Navigate to="/links/new" replace />} />
          <Route path="/manage" element={<Navigate to="/links" replace />} />
          <Route path="/manage/:id" element={<LegacyLinkDetail />} />
          <Route path="/stats" element={<Navigate to="/links" replace />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <Footer />
    </BrowserRouter>
    </AuthProvider>
    </AppScope>
  );
}

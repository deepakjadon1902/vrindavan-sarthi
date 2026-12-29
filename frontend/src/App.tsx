import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Suspense, lazy, useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import ProtectedRoute from "@/router/ProtectedRoute";
import AdminRoute from "@/router/AdminRoute";
import PartnerRoute from "@/router/PartnerRoute";
import { useSettingsStore } from "@/store/settingsStore";
import { useAuthStore } from "@/store/authStore";
import ScrollToTop from "@/components/ScrollToTop";
import RouteSEO from "@/components/RouteSEO";
import SEOBreadcrumbs from "@/components/SEOBreadcrumbs";
import ErrorBoundary from "@/components/ErrorBoundary";
import AndroidOAuthV2Handler from "@/components/AndroidOAuthV2Handler";
import CustomerMobileNav from "@/components/layout/CustomerMobileNav";
import AndroidViewportCoordinator from "@/components/AndroidViewportCoordinator";
import ConnectivityStatusBanner from "@/components/ConnectivityStatusBanner";

const Home = lazy(() => import("@/pages/Home"));
const Hotels = lazy(() => import("@/pages/Hotels"));
const HotelDetail = lazy(() => import("@/pages/HotelDetail"));
const Rooms = lazy(() => import("@/pages/Rooms"));
const RoomTypeDetail = lazy(() => import("@/pages/RoomTypeDetail"));
const Cabs = lazy(() => import("@/pages/Cabs"));
const CabDetail = lazy(() => import("@/pages/CabDetail"));
const Tours = lazy(() => import("@/pages/Tours"));
const TourDetail = lazy(() => import("@/pages/TourDetail"));
const Shop = lazy(() => import("@/pages/Shop"));
const ProductDetail = lazy(() => import("@/pages/ProductDetail"));
const About = lazy(() => import("@/pages/About"));
const Contact = lazy(() => import("@/pages/Contact"));
const Careers = lazy(() => import("@/pages/Careers"));
const Terms = lazy(() => import("@/pages/Terms"));
const Privacy = lazy(() => import("@/pages/Privacy"));
const DeleteAccount = lazy(() => import("@/pages/DeleteAccount"));
const CancellationPolicy = lazy(() => import("@/pages/CancellationPolicy"));
const VerifyBooking = lazy(() => import("@/pages/VerifyBooking"));
const TrackOrder = lazy(() => import("@/pages/TrackOrder"));
const Login = lazy(() => import("@/pages/Login"));
const ForgotPassword = lazy(() => import("@/pages/ForgotPassword"));
const ResetPassword = lazy(() => import("@/pages/ResetPassword"));
const Register = lazy(() => import("@/pages/Register"));
const AuthGoogleCallback = lazy(() => import("@/pages/AuthGoogleCallback"));
const NotFound = lazy(() => import("@/pages/NotFound"));
const Profile = lazy(() => import("@/pages/user/Profile"));
const MyBookings = lazy(() => import("@/pages/user/MyBookings"));
const BookingDetail = lazy(() => import("@/pages/user/BookingDetail"));
const BookingConfirmation = lazy(() => import("@/pages/user/BookingConfirmation"));
const MyOrders = lazy(() => import("@/pages/user/MyOrders"));
const DesignSystemPreview = lazy(() => import("@/pages/DesignSystemPreview"));

const AdminLogin = lazy(() => import("@/pages/admin/AdminLogin"));
const AdminLayout = lazy(() => import("@/pages/admin/AdminLayout"));
const AdminDashboard = lazy(() => import("@/pages/admin/AdminDashboard"));
const ManageHotels = lazy(() => import("@/pages/admin/ManageHotels"));
const ManageCabs = lazy(() => import("@/pages/admin/ManageCabs"));
const ManageCabFares = lazy(() => import("@/pages/admin/ManageCabFares"));
const ManageTours = lazy(() => import("@/pages/admin/ManageTours"));
const ManageBookings = lazy(() => import("@/pages/admin/ManageBookings"));
const AdminInventory = lazy(() => import("@/pages/admin/AdminInventory"));
const AdminAvailabilityCalendar = lazy(() => import("@/pages/admin/AdminAvailabilityCalendar"));
const AdminPayments = lazy(() => import("@/pages/admin/AdminPayments"));
const AdminPartnerPayouts = lazy(() => import("@/pages/admin/AdminPartnerPayouts"));
const AdminBankVerification = lazy(() => import("@/pages/admin/AdminBankVerification"));
const AdminOperations = lazy(() => import("@/pages/admin/AdminOperations"));
const AdminChannelManager = lazy(() => import("@/pages/admin/AdminChannelManager"));
const ManagePartners = lazy(() => import("@/pages/admin/ManagePartners"));
const ManageProducts = lazy(() => import("@/pages/admin/ManageProducts"));
const AdminOrders = lazy(() => import("@/pages/admin/AdminOrders"));
const ManageUsers = lazy(() => import("@/pages/admin/ManageUsers"));
const AdminCareers = lazy(() => import("@/pages/admin/AdminCareers"));
const AdminCareerApplications = lazy(() => import("@/pages/admin/AdminCareerApplications"));
const AdminAccountDeletionRequests = lazy(() => import("@/pages/admin/AdminAccountDeletionRequests"));
const ManagePartnerRequests = lazy(() => import("@/pages/admin/ManagePartnerRequests"));
const AdminNotifications = lazy(() => import("@/pages/admin/AdminNotifications"));
const AdminSettings = lazy(() => import("@/pages/admin/AdminSettings"));
const AdminCancellations = lazy(() => import("@/pages/admin/AdminCancellations"));
const AdminRevenue = lazy(() => import("@/pages/admin/AdminRevenue"));
const AdminSupport = lazy(() => import("@/pages/admin/AdminSupport"));
const AdminReports = lazy(() => import("@/pages/admin/AdminReports"));
const AdminAuditLogs = lazy(() => import("@/pages/admin/AdminAuditLogs"));
const AdminRoles = lazy(() => import("@/pages/admin/AdminRoles"));
const AdminBusinessPolicies = lazy(() => import("@/pages/admin/AdminBusinessPolicies"));

const PartnerLayout = lazy(() => import("@/pages/partner/PartnerLayout"));
const PartnerDashboard = lazy(() => import("@/pages/partner/PartnerDashboard"));
const PartnerAddHotel = lazy(() => import("@/pages/partner/PartnerAddHotel"));
const PartnerAddCab = lazy(() => import("@/pages/partner/PartnerAddCab"));
const PartnerInventory = lazy(() => import("@/pages/partner/PartnerInventory"));
const PartnerRates = lazy(() => import("@/pages/partner/PartnerRates"));
const PartnerAvailabilityCalendar = lazy(() => import("@/pages/partner/PartnerAvailabilityCalendar"));
const PartnerBookings = lazy(() => import("@/pages/partner/PartnerBookings"));
const PartnerPayments = lazy(() => import("@/pages/partner/PartnerPayments"));
const PartnerBankDetails = lazy(() => import("@/pages/partner/PartnerBankDetails"));
const PartnerProfileSettings = lazy(() => import("@/pages/partner/PartnerProfileSettings"));
const PartnerCommunications = lazy(() => import("@/pages/partner/PartnerCommunications"));
const PartnerTermsPdf = lazy(() => import("@/pages/partner/PartnerTermsPdf"));
const PartnerQRScannerPage = lazy(() => import("@/pages/partner/PartnerQRScannerPage"));

const queryClient = new QueryClient();

const PublicLayout = ({ children }: { children: React.ReactNode }) => {
  const { isAuthenticated, user } = useAuthStore();
  const location = useLocation();
  const isCareerPath = location.pathname === "/careers" || location.pathname.startsWith("/careers/");

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("adminView") === "1") {
      try {
        sessionStorage.setItem("vvs_admin_view", "1");
      } catch {
        // ignore
      }
    }
  }, [location.search]);

  const allowAdminView = (() => {
    const params = new URLSearchParams(location.search);
    if (params.get("adminView") === "1") return true;
    try {
      return sessionStorage.getItem("vvs_admin_view") === "1";
    } catch {
      return false;
    }
  })();

  if (isAuthenticated && user?.role === "partner") {
    return <Navigate to="/partner" replace />;
  }

  // Admins can open the public careers site from the admin panel. Keeping this
  // exception path-based makes the link shareable without an admin-only query
  // string and prevents the public page from bouncing back to /admin.
  if (isAuthenticated && user?.role === "admin" && !allowAdminView && !isCareerPath) {
    return <Navigate to="/admin" replace />;
  }

  return (
    <div className="braj-page">
      <Navbar />
      <SEOBreadcrumbs />
      <main className="pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0"><ErrorBoundary>{children}</ErrorBoundary></main>
      <Footer />
      <CustomerMobileNav />
    </div>
  );
};

const FeatureRoute = ({ enabled, children }: { enabled: boolean; children: React.ReactNode }) => {
  if (!enabled) return <Navigate to="/" replace />;
  return <>{children}</>;
};

const App = () => {
  const refreshSettings = useSettingsStore((s) => s.refreshSettings);
  const shopEnabled = useSettingsStore((s) => s.settings.shopEnabled);
  const trackOrderEnabled = useSettingsStore((s) => s.settings.trackOrderEnabled);

  useEffect(() => {
    refreshSettings();
  }, [refreshSettings]);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Sonner />
        <BrowserRouter>
          <AndroidViewportCoordinator />
          <AndroidOAuthV2Handler />
          <ConnectivityStatusBanner />
          <RouteSEO />
          <ScrollToTop />
          <Suspense fallback={<div className="pt-24 pb-16 text-center font-body text-muted-foreground">Loading…</div>}>
            <Routes>
              <Route path="/" element={<PublicLayout><Home /></PublicLayout>} />
              <Route path="/hotels" element={<PublicLayout><Hotels /></PublicLayout>} />
              <Route path="/hotels/:id" element={<PublicLayout><HotelDetail /></PublicLayout>} />
              <Route path="/rooms" element={<PublicLayout><Rooms /></PublicLayout>} />
              {/* Room-type details are shown via Hotel page; keep legacy param route as redirect */}
              <Route path="/rooms/:id" element={<Navigate to="/rooms" replace />} />
              <Route path="/room-types/:id" element={<PublicLayout><RoomTypeDetail /></PublicLayout>} />
              <Route path="/cabs" element={<PublicLayout><Cabs /></PublicLayout>} />
              <Route path="/cabs/:id" element={<PublicLayout><CabDetail /></PublicLayout>} />
              <Route path="/tours" element={<PublicLayout><Tours /></PublicLayout>} />
              <Route path="/tours/:id" element={<PublicLayout><TourDetail /></PublicLayout>} />
              <Route path="/shop" element={<FeatureRoute enabled={shopEnabled}><PublicLayout><Shop /></PublicLayout></FeatureRoute>} />
              <Route path="/shop/:id" element={<FeatureRoute enabled={shopEnabled}><PublicLayout><ProductDetail /></PublicLayout></FeatureRoute>} />
              <Route path="/track-order" element={<FeatureRoute enabled={trackOrderEnabled}><PublicLayout><TrackOrder /></PublicLayout></FeatureRoute>} />
              <Route path="/about" element={<PublicLayout><About /></PublicLayout>} />
              <Route path="/contact" element={<PublicLayout><Contact /></PublicLayout>} />
              <Route path="/careers" element={<PublicLayout><Careers /></PublicLayout>} />
              <Route path="/careers/job/:jobId" element={<PublicLayout><Careers /></PublicLayout>} />
              <Route path="/careers/jobs/:jobId" element={<PublicLayout><Careers /></PublicLayout>} />
              {/* Legacy detail links remain valid while the canonical URL is /careers/job/:jobId. */}
              <Route path="/careers/:jobId" element={<PublicLayout><Careers /></PublicLayout>} />
              <Route path="/terms" element={<PublicLayout><Terms /></PublicLayout>} />
              <Route path="/privacy" element={<PublicLayout><Privacy /></PublicLayout>} />
              <Route path="/delete-account" element={<PublicLayout><DeleteAccount /></PublicLayout>} />
              <Route path="/cancellation-policy" element={<PublicLayout><CancellationPolicy /></PublicLayout>} />
              <Route path="/verify-booking" element={<PublicLayout><VerifyBooking /></PublicLayout>} />
              {import.meta.env.DEV && <Route path="/__design-system" element={<DesignSystemPreview />} />}

              <Route path="/login" element={<Login />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/register" element={<Register />} />
              <Route path="/auth/google/callback" element={<AuthGoogleCallback />} />

              <Route path="/profile" element={<ProtectedRoute><PublicLayout><Profile /></PublicLayout></ProtectedRoute>} />
              <Route path="/bookings" element={<ProtectedRoute><PublicLayout><MyBookings /></PublicLayout></ProtectedRoute>} />
              <Route path="/my-bookings" element={<Navigate to="/bookings" replace />} />
              <Route path="/bookings/:id/confirmed" element={<ProtectedRoute allowGuest><PublicLayout><BookingConfirmation /></PublicLayout></ProtectedRoute>} />
              <Route path="/bookings/:id" element={<ProtectedRoute allowGuest><PublicLayout><BookingDetail /></PublicLayout></ProtectedRoute>} />
              <Route path="/my-orders" element={<FeatureRoute enabled={shopEnabled}><ProtectedRoute><PublicLayout><MyOrders /></PublicLayout></ProtectedRoute></FeatureRoute>} />

              <Route path="/partner" element={<PartnerRoute><PartnerLayout /></PartnerRoute>}>
                <Route index element={<PartnerDashboard />} />
                <Route path="hotels" element={<PartnerAddHotel />} />
                <Route path="cabs" element={<PartnerAddCab />} />
                <Route path="inventory" element={<PartnerInventory />} />
                <Route path="rates" element={<PartnerRates />} />
                <Route path="availability" element={<PartnerAvailabilityCalendar />} />
                <Route path="listings" element={<Navigate to="/partner/availability" replace />} />
                <Route path="bookings" element={<PartnerBookings />} />
                <Route path="scan" element={<PartnerQRScannerPage />} />
                <Route path="payments" element={<PartnerPayments />} />
                <Route path="bank-details" element={<PartnerBankDetails />} />
                <Route path="terms" element={<PartnerTermsPdf />} />
                <Route path="profile-settings" element={<PartnerProfileSettings />} />
                <Route path="communications" element={<PartnerCommunications />} />
              </Route>

              <Route path="/admin/login" element={<AdminLogin />} />
              <Route path="/admin" element={<AdminRoute><AdminLayout /></AdminRoute>}>
                <Route index element={<AdminDashboard />} />
                <Route path="hotels" element={<ManageHotels />} />
                <Route path="inventory" element={<AdminInventory />} />
                <Route path="availability" element={<AdminAvailabilityCalendar />} />
                <Route path="cabs" element={<ManageCabs />} />
                <Route path="cab-fares" element={<ManageCabFares />} />
                <Route path="tours" element={<ManageTours />} />
                <Route path="partners" element={<ManagePartners />} />
                <Route path="partner-requests" element={<ManagePartnerRequests />} />
                <Route path="notifications" element={<AdminNotifications />} />
                <Route path="bookings" element={<ManageBookings />} />
                <Route path="scan" element={<PartnerQRScannerPage isAdmin />} />
                <Route path="payments" element={<AdminPayments />} />
                <Route path="partner-payouts" element={<AdminPartnerPayouts />} />
                <Route path="bank-verification" element={<AdminBankVerification />} />
                <Route path="operations" element={<AdminOperations />} />
                <Route path="channel-manager" element={<AdminChannelManager />} />
                <Route path="products" element={<ManageProducts />} />
                <Route path="orders" element={<AdminOrders />} />
                <Route path="users" element={<ManageUsers />} />
                <Route path="careers" element={<AdminCareers />} />
                <Route path="careers/jobs/:jobId/applications" element={<AdminCareerApplications />} />
                {/* Legacy applicant links remain valid while the canonical URL includes /jobs/. */}
                <Route path="careers/:jobId/applications" element={<AdminCareerApplications />} />
                <Route path="account-deletion-requests" element={<AdminAccountDeletionRequests />} />
                <Route path="cancellations" element={<AdminCancellations />} />
                <Route path="policies" element={<AdminBusinessPolicies />} />
                <Route path="revenue" element={<AdminRevenue />} />
                <Route path="support" element={<AdminSupport />} />
                <Route path="reports" element={<AdminReports />} />
                <Route path="audit-logs" element={<AdminAuditLogs />} />
                <Route path="roles" element={<AdminRoles />} />
                <Route path="settings" element={<AdminSettings />} />
              </Route>

              <Route path="*" element={<PublicLayout><NotFound /></PublicLayout>} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
};

export default App;

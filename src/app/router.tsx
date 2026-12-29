import { createBrowserRouter } from "react-router";

import { GuestOnly, RequireAuth, Root, ShellIfSignedIn } from "@app/guards";
import {
  ConnectPage,
  InvitedPage,
  LegalPage,
  LoginCallbackPage,
  LoginPage,
  NotFoundPage,
  OpenInAppPage,
  PaymentResultPage,
  PaymentsPage,
  PlanWizardPage,
  ProfilePage,
  PurchasePage,
  ReferralPage,
  ReviewSignInPage,
  SubscriptionPage,
  UnsubscribePage,
} from "@app/lazy-pages";
import { serverPageLoader } from "@app/server-page";
import { RouteErrorPage } from "@pages/route-error/RouteErrorPage";
import { Spinner } from "@shared/ui/Spinner";
import { AppShell } from "@widgets/app-shell/AppShell";

export const router = createBrowserRouter([
  {
    element: <Root />,
    errorElement: <RouteErrorPage />,
    children: [
      {
        path: "/login",
        element: (
          <GuestOnly>
            <LoginPage />
          </GuestOnly>
        ),
      },
      { path: "/login/callback/:provider", element: <LoginCallbackPage /> },
      {
        path: "/login/review",
        element: (
          <GuestOnly>
            <ReviewSignInPage />
          </GuestOnly>
        ),
      },
      {
        path: "/payment/result",
        element: (
          <RequireAuth>
            <PaymentResultPage />
          </RequireAuth>
        ),
      },
      { path: "/unsubscribe", element: <UnsubscribePage /> },
      { path: "/connect/open", element: <OpenInAppPage /> },
      {
        path: "/legal",
        element: <ShellIfSignedIn />,
        children: [
          { index: true, element: <LegalPage /> },
          { path: ":kind", element: <LegalPage /> },
        ],
      },
      {
        element: (
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        ),
        children: [
          { index: true, element: <SubscriptionPage /> },
          { path: "subscription/:id/connect", element: <ConnectPage /> },
          { path: "purchase", element: <PurchasePage /> },
          { path: "purchase/:planId", element: <PlanWizardPage /> },
          { path: "invite", element: <ReferralPage /> },
          { path: "invite/friends", element: <InvitedPage /> },
          { path: "profile", element: <ProfilePage /> },
          { path: "profile/payments", element: <PaymentsPage /> },
        ],
      },
      {
        path: "*",
        element: <NotFoundPage />,
        loader: serverPageLoader(() => router.state.navigation.location),
        hydrateFallbackElement: <Spinner size="page" />,
      },
    ],
  },
]);

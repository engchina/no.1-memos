import { Navigate, Outlet } from "react-router-dom";
import useCurrentUser from "@/hooks/useCurrentUser";
import { ROUTES } from "./routes";

/**
 * Index-route gate mounted at `/`. Desktop auth is automatic, so the local
 * home route can render directly even while auth initialization is settling.
 */
export const LandingRoute = () => {
  return <Outlet />;
};

/**
 * Guard for routes that require an authenticated user. The desktop app signs
 * the local user in automatically, so this only triggers in transient states
 * (e.g. before auth initialization finished); redirect to the local home page.
 */
export const RequireAuthRoute = () => {
  const currentUser = useCurrentUser();

  if (!currentUser) {
    return <Navigate to={ROUTES.HOME} replace />;
  }

  return <Outlet />;
};

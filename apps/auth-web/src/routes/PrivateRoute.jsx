import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import authApiService from "../api/AuthApiService";

export default function PrivateRoute({ children }) {
  const [status, setStatus] = useState(() => {
    if (authApiService.isDemoSession()) return "authenticated";
    return authApiService.isAuthenticated() ? "checking" : "unauthenticated";
  });

  useEffect(() => {
    if (status !== "checking") return;

    let active = true;
    authApiService.getMe()
      .then((user) => {
        if (!active) return;
        authApiService.saveUser(user);
        setStatus("authenticated");
      })
      .catch((error) => {
        if (!active) return;
        if (error.response?.status === 401) {
          authApiService.logout();
        }
        setStatus("unauthenticated");
      });

    return () => {
      active = false;
    };
  }, [status]);

  if (status === "checking") return null;

  if (status === "unauthenticated") {
    return <Navigate to="/auth" replace />;
  }

  return children;
}

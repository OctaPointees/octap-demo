"use client";

import { Clock } from "lucide-react";

import { useAuth } from "@/components/auth/auth-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

/** Shown under the header after a session ends on its own. */
export function SessionExpiredNotice() {
  const { sessionExpired } = useAuth();
  if (!sessionExpired) return null;
  return (
    <Alert className="mb-6">
      <Clock />
      <AlertTitle>Session expired, sign in again</AlertTitle>
      <AlertDescription>Use the Google button in the header to continue.</AlertDescription>
    </Alert>
  );
}

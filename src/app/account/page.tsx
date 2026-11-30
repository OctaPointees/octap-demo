import { AccountView } from "@/components/account/account-view";
import { SessionExpiredNotice } from "@/components/auth/session-expired-notice";

export const metadata = { title: "Your account | Thread & Co." };

export default function AccountPage() {
  return (
    <div className="flex flex-col gap-6">
      <SessionExpiredNotice />
      <h1 className="font-heading text-2xl font-semibold tracking-tight">Your rewards</h1>
      <AccountView />
    </div>
  );
}

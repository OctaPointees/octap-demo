import { SessionExpiredNotice } from "@/components/auth/session-expired-notice";
import { ConfigNotice } from "@/components/config-notice";
import { MyVouchers } from "@/components/rewards/my-vouchers";
import { RewardsCatalog } from "@/components/rewards/rewards-catalog";
import { missingServerEnv } from "@/lib/env";

export const metadata = { title: "Vouchers | Thread & Co." };
export const dynamic = "force-dynamic";

export default function RewardsPage() {
  const missing = missingServerEnv();

  return (
    <div className="flex flex-col gap-8">
      <SessionExpiredNotice />
      <section className="flex flex-col gap-2">
        <p className="text-xs font-medium tracking-widest text-muted-foreground uppercase">
          Vouchers
        </p>
        <h1 className="font-heading text-3xl font-semibold tracking-tight">
          Trade your points for vouchers.
        </h1>
        <p className="max-w-xl text-muted-foreground">
          Points leave your balance only when you sign the claim on your own
          device, and each voucher works once.
        </p>
      </section>

      {missing.length > 0 ? (
        <ConfigNotice missing={missing} />
      ) : (
        <RewardsCatalog />
      )}

      <div className="h-4"></div>

      <MyVouchers />
    </div>
  );
}

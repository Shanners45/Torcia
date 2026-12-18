import { redirect } from "next/navigation"

// Verification now lives in Account settings.
export default function KycRedirect() {
  redirect("/dashboard/settings?tab=verification")
}

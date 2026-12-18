import { redirect } from "next/navigation"

// The merchant activity log was removed; Torcia staff still see each store's audit trail in the admin console.
export default function ActivityPage() {
  redirect("/dashboard")
}

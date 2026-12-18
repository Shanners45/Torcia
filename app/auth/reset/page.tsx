"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Loader2 } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { AuthShell, Field, FieldGroup, Notice, PrimaryButton, Strength, passwordOk } from "@/components/auth/auth-shell"

/** Landing page of the password-reset email (the callback route has already signed the user in). */
export default function ResetPasswordPage() {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const [ready, setReady] = useState<boolean | null>(null)
  const [email, setEmail] = useState("")
  const [pw, setPw] = useState("")
  const [confirm, setConfirm] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => { supabase.auth.getUser().then(({ data }) => { setReady(!!data.user); setEmail(data.user?.email || "") }) }, [supabase])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!passwordOk(pw, email)) return setError("Use 10+ characters with letters and numbers, and don't include your email name.")
    if (pw !== confirm) return setError("The passwords don't match.")
    setSaving(true)
    const { error: err } = await supabase.auth.updateUser({ password: pw, data: { password_changed_at: new Date().toISOString() } })
    setSaving(false)
    if (err) return setError(/different from the old/i.test(err.message) ? "Pick a password you haven't used before." : err.message)
    // Other devices keep their sessions until they expire; sign them out now that the password changed.
    await supabase.auth.signOut({ scope: "others" })
    router.replace("/dashboard")
    router.refresh()
  }

  return (
    <AuthShell tabs={false} title="Set a new password" subtitle={ready === false ? undefined : "Choose a strong password you don't use anywhere else."}
      footer={<Link href="/auth/login" className="font-semibold text-slate-600 transition hover:text-slate-900">Back to sign in</Link>}>
      {ready === null ? <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-slate-400" /></div>
        : ready === false ? <Notice>This reset link has expired or was already used. Request a new one from the sign-in page.</Notice>
          : (
            <form onSubmit={save} className="space-y-4">
              <Notice>{error}</Notice>
              <div>
                <FieldGroup error={!!error}>
                  <Field label="New password" password autoFocus autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="New password" />
                  <Field label="Confirm password" password autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Type it again" />
                </FieldGroup>
                <Strength value={pw} email={email} />
              </div>
              <PrimaryButton type="submit" loading={saving} disabled={saving || !pw || !confirm}>Save and sign in</PrimaryButton>
            </form>
          )}
    </AuthShell>
  )
}

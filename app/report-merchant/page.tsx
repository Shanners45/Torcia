import { Header } from "@/components/landing/header"
import { Footer } from "@/components/landing/footer"
import { ShieldAlert } from "lucide-react"
import { ReportForm } from "@/components/landing/report-form"

export default function ReportMerchantPage() {
  return (
    <main className="min-h-screen bg-[#FAFAFA] flex flex-col">
      <Header />
      
      <div className="flex-1 pt-32 pb-24 px-4">
        <div className="max-w-2xl mx-auto">
          
          {/* Header */}
          <div className="text-center mb-12">
            <div className="w-16 h-16 mx-auto bg-rose-100 rounded-2xl flex items-center justify-center text-rose-600 mb-6 shadow-sm">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <h1 className="text-4xl font-extrabold text-slate-900 mb-4 tracking-tight">
              Report a Merchant
            </h1>
            <p className="text-slate-500 text-lg">
              If you experienced a scam, fraud, or inappropriate behavior from a Torcia merchant, please let us know. We take these reports seriously.
            </p>
          </div>

          {/* Form Card */}
          <div className="bg-white rounded-[2rem] p-8 md:p-12 shadow-[0_8px_30px_rgb(0,0,0,0.04)] border border-slate-100">
            <ReportForm />
          </div>

        </div>
      </div>

      <Footer />
    </main>
  )
}

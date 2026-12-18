import { Header } from "@/components/landing/header"
import { Hero } from "@/components/landing/hero"
import { Features } from "@/components/landing/features"
import { Pricing } from "@/components/landing/pricing"
import { Footer } from "@/components/landing/footer"
import { TrustBanner } from "@/components/landing/trust-banner"
import { HomeBeforeAfter, HomeFaq, HomeHowItWorks } from "@/components/landing/page-content"

// Pricing is read from the database; refresh the cached page every 5 minutes.
export const revalidate = 300

export default function Home() {
  return (
    <main className="min-h-screen bg-white flex flex-col">
      <Header />
      <div className="flex-1">
        <Hero />
        <TrustBanner />
        <HomeBeforeAfter />
        <Features />
        <HomeHowItWorks />
        <Pricing />
        <HomeFaq />
      </div>
      <Footer />
    </main>
  )
}

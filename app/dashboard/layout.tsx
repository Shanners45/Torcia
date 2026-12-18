"use client"

import { useState, createContext, useContext } from "react"
import { DashboardSidebar, DashboardTopbar, VerificationBanner } from "@/components/dashboard/dashboard-shell"
import { AssistantProvider, AssistantRail, HelpPanel, useAssistant } from "@/components/dashboard/help-assistant"
import { MerchantProvider } from "@/lib/merchant-context"

interface SidebarContextType {
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (v: boolean) => void;
}
export const SidebarContext = createContext<SidebarContextType>({ sidebarCollapsed: false, setSidebarCollapsed: () => {} })

export const useSidebar = () => useContext(SidebarContext)

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  return (
    <MerchantProvider>
      <AssistantProvider>
        <SidebarContext.Provider value={{ sidebarCollapsed: collapsed, setSidebarCollapsed: setCollapsed }}>
          <div className="min-h-screen bg-[#FAFAFA] font-sans text-gray-900">
            <DashboardSidebar isCollapsed={collapsed} onToggle={setCollapsed} mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />
            <Content collapsed={collapsed} onMenu={() => setMobileOpen(true)}>{children}</Content>
            <HelpPanel />
            <AssistantRail />
          </div>
        </SidebarContext.Provider>
      </AssistantProvider>
    </MerchantProvider>
  )
}

/** Leaves room for the sidebar on the left and, on wide screens, for the open Torcia AI panel on the right. */
function Content({ collapsed, onMenu, children }: { collapsed: boolean; onMenu: () => void; children: React.ReactNode }) {
  const { open, width, resizing } = useAssistant()
  return (
    <div style={{ "--help-w": `${width}px` } as React.CSSProperties}
      className={`min-w-0 ${resizing ? "" : "transition-[margin] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]"} ${collapsed ? "lg:ml-[72px]" : "lg:ml-[248px]"} lg:mr-12 ${open ? "xl:mr-[calc(var(--help-w)+3rem)]" : ""}`}>
      <DashboardTopbar onMenu={onMenu} />
      <VerificationBanner />
      <main className="p-4 sm:p-6">{children}</main>
    </div>
  )
}

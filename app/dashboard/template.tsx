// Pages render directly; loading states are skeletons (see each page and app/dashboard/loading.tsx).
export default function DashboardTemplate({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}

export function PageContainer({ children }) {
  return (
    <main className="pesopilot-page min-h-[calc(100vh-64px)] p-4 sm:p-container-margin lg:ml-[240px]">
      {children}
    </main>
  )
}

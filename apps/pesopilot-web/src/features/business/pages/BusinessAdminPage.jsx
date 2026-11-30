import { BranchBackupPanel } from '../operations/BranchBackupPanel.jsx'
import { Link } from 'react-router-dom'
import { AutomaticBusinessBackup } from '../components/AutomaticBusinessBackup.jsx'
import { DailyStock } from '../components/DailyStock.jsx'
import { ProductPhotoManager } from '../components/ProductPhotoManager.jsx'
import { BusinessShell } from '../components/BusinessShell.jsx'
import { WorkspaceStatus } from '../components/WorkspaceStatus.jsx'
import { ProductForm } from '../components/ProductForm.jsx'
import { ProductPricing } from '../components/ProductPricing.jsx'
import { HistoricalCostCorrections } from '../components/HistoricalCostCorrections.jsx'
import { InventoryPanel } from '../components/InventoryPanel.jsx'
import { SalesHistory } from '../components/SalesHistory.jsx'
import { BusinessBackupPanel } from '../components/BusinessBackupPanel.jsx'
import { Card } from '@/components/ui/Card.jsx'
import { dateTime } from '../components/businessPresentation.js'
import { useBusinessWorkspace } from '../hooks/useBusinessWorkspace.js'
import { useWorkspaceRoute } from '../hooks/useWorkspaceRoute.js'

const headings = {
  inventory: ['Inventory', 'Manage products, receive stock, and record adjustments.'],
  'legacy-pricing': ['Legacy device pricing', 'Manage selling prices and purchase costs on this browser’s original POS ledger only. This does not change the shared catalog or branch records.'],
  pricing: ['Pricing', 'Manage selling prices and purchase costs on this device.'],
  history: ['Sales Analytics', 'Track revenue and best sellers.'],
  settings: ['Settings / Backup', 'Keep your Business records safe on this device.'],
}

export function BusinessAdminPage({ screen }) {
  useWorkspaceRoute('business')
  const workspace = useBusinessWorkspace()
  const disabled = workspace.isLoading || Boolean(workspace.error)
  return <BusinessShell>
    <div className="business-page-heading"><h1 className="font-heading text-3xl font-semibold">{headings[screen][0]}</h1><p className="mt-2 text-content-muted">{headings[screen][1]}</p></div>
    <WorkspaceStatus workspace={workspace} />
    {screen === 'inventory' ? <>
      <InventoryPanel products={workspace.products} adjustStock={workspace.adjustStock} disabled={disabled}>
        <DailyStock products={workspace.products} receiveStock={workspace.receiveStock} disabled={disabled} />
      </InventoryPanel>
      <ProductForm products={workspace.products} addProduct={workspace.addProduct} disabled={disabled} />
      <details><summary className="cursor-pointer py-3 font-semibold">Manage product photos</summary>
      <ProductPhotoManager products={workspace.products} photos={workspace.photos} uploadPhoto={workspace.uploadPhoto} removePhoto={workspace.removePhoto} disabled={disabled} />
      </details>
    </> : null}
    {(screen === 'legacy-pricing' || screen === 'pricing') ? <>
      <ProductPricing disabled={disabled} products={workspace.products} updatePricing={workspace.updatePricing} />
      <HistoricalCostCorrections disabled={disabled} sales={workspace.sales}
        events={workspace.events} correctHistoricalCost={workspace.correctHistoricalCost} />
    </> : null}
    {screen === 'history' && !disabled ? <SalesHistory sales={workspace.sales} corrections={workspace.events} /> : null}
    {screen === 'settings' ? <>
      <BranchBackupPanel />
      <p>Legacy device tools below apply only to this browser’s original POS ledger. Operational branch records use the separate export above.</p>
      <Link to="/business/legacy-pricing" className="inline-flex min-h-11 items-center underline">Legacy device pricing and historical cost corrections</Link>
      <Link to="/business/history" className="inline-flex min-h-11 items-center underline">Legacy device sales archive</Link>
      <Link to="/business/legacy-audit" className="inline-flex min-h-11 items-center underline">Legacy device daily audits</Link>
      <Card className="space-y-3 p-5"><h2 className="font-heading text-xl font-semibold">Device & data</h2><p className="text-sm text-content-muted">Business data stays in this browser profile and can be erased. Local data and this URL alone do not provide secure account access. Protect this device and its browser profile. Business records are local until sync is configured.</p><p className="text-sm text-content-muted">Cash, GCash and Coop Pay are manually recorded payment methods. No external payment settlement is verified.</p></Card>
      <BusinessBackupPanel refresh={workspace.refresh} disabled={workspace.isLoading} />
      <AutomaticBusinessBackup />
      <Card className="p-5"><h2 className="font-heading text-lg font-semibold">Internal Activity History</h2><p className="mb-3 text-sm text-content-muted">Recent 15 events; not a tamper-proof audit log.</p>
        {!disabled ? workspace.events.length ? <ul className="divide-y divide-outline-variant">{workspace.events.slice(0, 15).map((event) => <li key={event.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span>{event.type.replaceAll('_', ' ')}{event.payload.poolNameSnapshot ? ` · ${event.payload.poolNameSnapshot}` : ''}{event.type === 'stock_adjustment' ? ` · ${event.payload.delta} · ${event.payload.reason}` :
          event.type === 'cost_correction' ? ` · ${event.payload.productNameSnapshot} · ${event.payload.reason}` : ''}</span><time dateTime={event.occurredAt}>{dateTime(event.occurredAt)}</time></li>)}</ul> : <p className="text-sm text-content-muted">No recorded activity.</p> : null}
      </Card>
    </> : null}
  </BusinessShell>
}

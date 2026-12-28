import { Badge } from '@/components/ui/Badge.jsx'
import { MobileLedgerRow } from '@/components/layout/MobileLedgerRow.jsx'

export function SavingsCard({
  formattedAmount,
  onDelete,
  onEdit,
  savings,
}) {
  return (
    <MobileLedgerRow title={savings.source} date={savings.date} amount={formattedAmount} icon="savings"
      onEdit={() => onEdit(savings)} onDelete={() => onDelete(savings)}>
      <Badge>{savings.cutoffName}</Badge>
      {savings.note && <p className="break-words text-sm text-content-muted">{savings.note}</p>}
    </MobileLedgerRow>
  )
}

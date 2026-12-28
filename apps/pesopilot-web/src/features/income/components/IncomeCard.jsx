import { Badge } from '@/components/ui/Badge.jsx'
import { MobileLedgerRow } from '@/components/layout/MobileLedgerRow.jsx'

export function IncomeCard({
  formattedAmount,
  income,
  onDelete,
  onEdit,
}) {
  return (
    <MobileLedgerRow title={income.source} date={income.date} amount={formattedAmount} icon="account_balance_wallet"
      onEdit={() => onEdit(income)} onDelete={() => onDelete(income)}>
      <Badge>{income.cutoffName}</Badge>
      {income.note && <p className="break-words text-sm text-content-muted">{income.note}</p>}
    </MobileLedgerRow>
  )
}

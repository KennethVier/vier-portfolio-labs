import { Badge } from '@/components/ui/Badge.jsx'
import { MobileLedgerRow } from '@/components/layout/MobileLedgerRow.jsx'

const categoryIcons = {
  food: 'restaurant', transport: 'directions_bus', bills: 'receipt_long',
  groceries: 'shopping_basket', shopping: 'shopping_bag', emergency: 'medical_services',
}

export function ExpenseCard({ expense, categoryName, formattedAmount, onDelete, onEdit }) {
  return (
    <MobileLedgerRow title={expense.merchant || 'Untitled expense'} date={expense.date}
      secondary={categoryName} amount={formattedAmount} icon={categoryIcons[expense.categoryId] ?? 'receipt_long'}
      onEdit={() => onEdit(expense)} onDelete={() => onDelete(expense)}>
      <div className="flex flex-wrap gap-2">
        <Badge>{categoryName}</Badge>
        {expense.paymentMethod && <Badge>{expense.paymentMethod}</Badge>}
        {expense.emotionTag && <Badge>{expense.emotionTag}</Badge>}
      </div>
      {expense.note && <p className="break-words text-sm text-content-muted">{expense.note}</p>}
    </MobileLedgerRow>
  )
}

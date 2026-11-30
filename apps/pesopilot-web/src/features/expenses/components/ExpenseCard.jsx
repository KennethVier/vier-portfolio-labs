import { Badge } from '@/components/ui/Badge.jsx'
import { Button } from '@/components/ui/Button.jsx'
import { Card } from '@/components/ui/Card.jsx'

const categoryIcons = {
  food: 'restaurant', transport: 'directions_bus', bills: 'receipt_long',
  groceries: 'shopping_basket', shopping: 'shopping_bag', emergency: 'medical_services',
}

export function ExpenseCard({ expense, categoryName, formattedAmount, onDelete, onEdit }) {
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <span className="material-symbols-outlined grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary-fixed text-primary" aria-hidden="true">
          {categoryIcons[expense.categoryId] ?? 'receipt_long'}
        </span>
        <div className="min-w-0 flex-1">
          <p className="break-words font-heading text-base font-semibold text-content">
            {expense.merchant || 'Untitled expense'}
          </p>
          <p className="mt-1 text-xs text-content-muted">{expense.date}</p>
        </div>
        <p className="max-w-[44%] break-words text-right font-heading text-base font-bold tracking-tight tabular-nums text-content">
          {formattedAmount}
        </p>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Badge>{categoryName}</Badge>
        {expense.paymentMethod ? <Badge>{expense.paymentMethod}</Badge> : null}
        {expense.emotionTag ? <Badge>{expense.emotionTag}</Badge> : null}
      </div>
      {expense.note ? (
        <p className="mt-3 text-sm text-content-muted">{expense.note}</p>
      ) : null}
      <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-outline-variant pt-3">
        <Button type="button" variant="secondary" onClick={() => onEdit(expense)}>
          Edit
        </Button>
        <Button type="button" variant="ghost" onClick={() => onDelete(expense)}>
          Delete
        </Button>
      </div>
    </Card>
  )
}

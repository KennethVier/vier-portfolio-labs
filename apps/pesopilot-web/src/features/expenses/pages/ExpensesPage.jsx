import { useEffect, useState } from 'react'

import { PageHeader } from '@/components/dashboard'
import { useHeader } from '@/components/layout/headerContext.js'
import { DismissiblePageHelper } from '@/components/guidance/DismissiblePageHelper.jsx'
import { Button } from '@/components/ui/Button.jsx'
import { ErrorState } from '@/components/ui/ErrorState.jsx'
import { LoadingState } from '@/components/ui/LoadingState.jsx'
import { Modal } from '@/components/ui/Modal.jsx'
import { Tooltip } from '@/components/ui/Tooltip.jsx'
import { PaginationControls } from '@/components/pagination/PaginationControls.jsx'
import { useResponsiveLedgerPagination } from '@/components/pagination/useResponsiveLedgerPagination.js'
import { useCompactViewport } from '@/components/layout/useCompactViewport.js'
import { MobileDisclosure } from '@/components/layout/MobileDisclosure.jsx'
import { MobileLedgerFilterSheet } from '@/components/layout/MobileLedgerFilterSheet.jsx'
import { MobileLedgerSummary } from '@/components/layout/MobileLedgerSummary.jsx'
import { AiQuickAddModal } from '@/features/manual-ai-expense/components/AiQuickAddModal.jsx'

import { ExpenseFilters } from '../components/ExpenseFilters.jsx'
import { EMPTY_EXPENSE_FILTERS } from '../constants/expenseConstants.js'
import { ExpenseForm } from '../components/ExpenseForm.jsx'
import { ExpenseList } from '../components/ExpenseList.jsx'
import { useExpenses } from '../hooks/useExpenses.js'

const currencyFormatter = new Intl.NumberFormat('en-PH', {
  currency: 'PHP',
  style: 'currency',
})

function ExpenseKpiCard({ helper, label, tone = 'content', value }) {
  const toneClasses = {
    content: 'text-content',
    critical: 'text-error',
    primary: 'text-primary',
    secondary: 'text-secondary',
    warning: 'text-tertiary',
  }

  return (
    <div className="pesopilot-panel rounded-xl border border-outline-variant bg-surface-container-lowest p-4">
      <p className="mb-2 text-xs font-semibold text-content-muted">
        {label}
      </p>
      <div className="flex flex-col items-start gap-1 2xl:flex-row 2xl:items-end 2xl:justify-between 2xl:gap-3">
        <span
          className={[
            'min-w-0 max-w-full break-words font-heading text-lg font-bold leading-6 tracking-tight tabular-nums sm:text-2xl 2xl:leading-8',
            toneClasses[tone],
          ].join(' ')}
        >
          {value}
        </span>
        {helper ? (
          <span className="text-xs font-medium leading-4 text-content-muted 2xl:text-right 2xl:text-sm 2xl:leading-5">
            {helper}
          </span>
        ) : null}
      </div>
    </div>
  )
}

function ExpensesKpiGrid({ expenseKpis }) {
  const kpiHelperText = expenseKpis.currentCutoffId ? 'Current review period' : 'This month'

  return (
    <div className="grid grid-cols-2 gap-3 2xl:grid-cols-4">
      <ExpenseKpiCard
        helper={kpiHelperText}
        label="Total Expenses"
        tone="primary"
        value={currencyFormatter.format(expenseKpis.totalExpenses)}
      />
      <ExpenseKpiCard
        helper={kpiHelperText}
        label="Transactions"
        tone="content"
        value={expenseKpis.transactionCount}
      />
      <ExpenseKpiCard
        helper={kpiHelperText}
        label="Largest Category"
        tone="warning"
        value={expenseKpis.largestCategory}
      />
      <ExpenseKpiCard
        helper={kpiHelperText}
        label="Avg Expense"
        tone="content"
        value={currencyFormatter.format(expenseKpis.averageExpense)}
      />
    </div>
  )
}

function ExpensesActionBar({
  categories,
  compact,
  filters,
  onAddExpense,
  onAiQuickAdd,
  onFilterChange,
}) {
  return (
    <div className="pesopilot-expense-actions flex flex-col gap-3 bg-background py-2 xl:sticky xl:top-16 xl:z-30 xl:flex-row xl:items-center xl:justify-between">
      <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0 sm:items-center sm:justify-end xl:order-2">
        <Tooltip text="Parse a natural-language expense and send it to Expense Inbox">
          <Button variant="secondary" onClick={onAiQuickAdd}>
            <span className="material-symbols-outlined text-lg" aria-hidden="true">
              auto_awesome
            </span>
            AI Quick Add
          </Button>
        </Tooltip>
        <Button onClick={onAddExpense}>
          <span className="material-symbols-outlined text-lg" aria-hidden="true">
            add
          </span>
          Add Expense
        </Button>
      </div>
      <div className="min-w-0 flex-1 xl:order-1">
        {compact ? (
          <MobileLedgerFilterSheet title="Filter transactions" emptySummary="All categories and dates" emptyFilters={EMPTY_EXPENSE_FILTERS} filters={filters} onChange={onFilterChange}>
            {(draft, updateDraft) => (
              <ExpenseFilters categories={categories} compact stacked filters={draft} framed={false} showSearch={false} onChange={updateDraft} />
            )}
          </MobileLedgerFilterSheet>
        ) : (
          <ExpenseFilters categories={categories} compact filters={filters} framed={false} showSearch={false} onChange={onFilterChange} />
        )}
      </div>
    </div>
  )
}

function ExpenseLedgerPanel({
  categories,
  expenses,
  isLoading,
  onDelete,
  onEdit,
  pagination,
}) {
  return (
    <div className="overflow-hidden rounded-xl md:border md:border-outline-variant md:bg-surface-container-lowest">
      {isLoading ? (
        <div className="p-3">
          <LoadingState label="Loading expenses" />
        </div>
      ) : (
        <ExpenseList
          categories={categories}
          expenses={expenses}
          onDelete={onDelete}
          onEdit={onEdit}
        />
      )}
      {!isLoading ? (
        <PaginationControls
          page={pagination.page}
          pageCount={pagination.pageCount}
          pageSize={pagination.pageSize}
              pageSizeOptions={pagination.pageSizeOptions}
          rangeLabel={pagination.range.label}
          total={pagination.total}
          onPageChange={pagination.setPage}
          onPageSizeChange={pagination.setPageSize}
        />
      ) : null}
    </div>
  )
}

export function ExpensesPage() {
  const compact = useCompactViewport()
  const [isAiQuickAddOpen, setIsAiQuickAddOpen] = useState(false)
  const [isExpensePanelOpen, setIsExpensePanelOpen] = useState(false)
  const { resetHeaderConfig, setHeaderConfig } = useHeader()
  const {
    categories,
    clearEditingExpense,
    deleteExpense,
    editingExpense,
    error,
    expenseKpis,
    expenses,
    filters,
    isLoading,
    isSaving,
    salaryCutoffs,
    saveExpense,
    setEditingExpense,
    updateFilters,
  } = useExpenses()
  const pagination = useResponsiveLedgerPagination({
    items: expenses,
    resetKey: JSON.stringify(filters),
    storageKey: 'pesopilot:expenses',
  })

  useEffect(() => {
    setHeaderConfig({
      searchPlaceholder: 'Search transactions...',
      searchValue: filters.search,
      showSearch: true,
      onSearchChange: (value) =>
        updateFilters({
          ...filters,
          search: value,
        }),
    })

    return () => resetHeaderConfig()
  }, [filters, resetHeaderConfig, setHeaderConfig, updateFilters])

  function openCreatePanel() {
    clearEditingExpense()
    setIsExpensePanelOpen(true)
  }

  function openEditPanel(expense) {
    setEditingExpense(expense)
    setIsExpensePanelOpen(true)
  }

  function closeExpensePanel() {
    clearEditingExpense()
    setIsExpensePanelOpen(false)
  }

  async function submitExpense(expense) {
    await saveExpense(expense)
    setIsExpensePanelOpen(false)
  }

  return (
    <div className="space-y-3 lg:space-y-6">
      <PageHeader
        eyebrow="Transactions"
        title="Expenses"
        description={compact ? "Record spending and find past transactions." : "Track, review and organize your everyday spending."}
      />
      {compact && <MobileLedgerSummary title="Total spent" scope={expenseKpis.currentCutoffId ? 'Current review period' : 'This month'} amount={currencyFormatter.format(expenseKpis.totalExpenses)} count={expenseKpis.transactionCount} countLabel="transactions" />}
      <MobileDisclosure title="Spending breakdown" summary="Largest category and average expense">
        <ExpensesKpiGrid expenseKpis={expenseKpis} />
      </MobileDisclosure>

      <div className="hidden lg:block">
      <DismissiblePageHelper
        pageKey="expenses"
        title="Official expense records"
        message="Expenses are official financial records. Use AI Quick Add for natural-language entry, then approve detected items in Expense Inbox."
      />
      </div>

      {error ? <ErrorState title="Unable to process expenses" message={error} /> : null}

      <ExpensesActionBar
        categories={categories}
        compact={compact}
        filters={filters}
        onAddExpense={openCreatePanel}
        onAiQuickAdd={() => setIsAiQuickAddOpen(true)}
        onFilterChange={updateFilters}
      />

      <Modal
        isOpen={isExpensePanelOpen || Boolean(editingExpense)}
        title={editingExpense ? 'Edit Expense' : 'Add Expense'}
        description={
          editingExpense
            ? 'Update an existing expense record.'
            : 'Add a manual spending entry.'
        }
        size="lg"
        onClose={closeExpensePanel}
      >
        <ExpenseForm
          categories={categories}
          currentCutoffId={expenseKpis.currentCutoffId}
          editingExpense={editingExpense}
          framed={false}
          isSaving={isSaving}
          salaryCutoffs={salaryCutoffs}
          onCancel={closeExpensePanel}
          onSubmit={submitExpense}
        />
      </Modal>

      {isAiQuickAddOpen ? (
        <AiQuickAddModal
          isOpen={isAiQuickAddOpen}
          onClose={() => setIsAiQuickAddOpen(false)}
        />
      ) : null}

      <ExpenseLedgerPanel
        categories={categories}
        expenses={pagination.paginatedItems}
        isLoading={isLoading}
        onDelete={deleteExpense}
        onEdit={openEditPanel}
        pagination={pagination}
      />
    </div>
  )
}

<script setup lang="ts">
import { apiErrorMessage, apiRequest } from '~/composables/useApi'
import { monthInline } from '~/utils/finance-period'
import PayrollPayouts from '~/components/finance/PayrollPayouts.vue'

/**
 * «Выдать зарплату»: record cash handed to one employee for one month.
 *
 * Any sum, not only the whole remainder: part of the month mid-way, or more
 * than is earned so far — what is left is recounted from the payouts. The
 * person's month is shown next to the form, so the payer sees what is owed
 * before typing, and the month's payouts below it can be undone.
 */
const props = defineProps<{
  employeeOptions: Array<{ value: string, label: string }>
  initialPeriod: string
  initialEmployeeId?: string
}>()
const emit = defineEmits<{ paid: [] }>()

const { t } = useI18n()

const thisMonth = new Date().toISOString().slice(0, 7)
const employeeId = ref(props.initialEmployeeId ?? '')
const period = ref(props.initialPeriod > thisMonth ? thisMonth : props.initialPeriod)
/* A type="number" input hands v-model a number, not a string. */
const amount = ref<string | number>('')
const note = ref('')

interface Row {
  employee: { id: string, name: string }
  currency: string
  salary: number | null
  workedMinutes: number
  net: number
  paid: number
  remaining: number
}

const query = computed(() => ({ period: period.value, employeeId: employeeId.value || undefined }))
const { data, pending, refresh } = useFetch<{ data: { rows: Row[] } }>(
  '/api/finance/payroll/summary',
  { query, credentials: 'include', watch: [query], immediate: Boolean(employeeId.value) }
)

const row = computed(() => {
  const mine = (data.value?.data.rows ?? []).filter(item => item.employee.id === employeeId.value)
  return mine.find(item => item.salary !== null) ?? mine.find(item => item.workedMinutes > 0) ?? mine[0] ?? null
})
const currency = computed(() => row.value?.currency ?? 'UZS')
const money = (value: number) => formatMoney(value, currency.value, 0)
const name = computed(() => props.employeeOptions.find(option => option.value === employeeId.value)?.label ?? '')

/** A fresh person or month suggests what is left, so a full payout is one click. */
watch(row, value => {
  if (value && amount.value === '') amount.value = value.remaining > 0 ? String(value.remaining) : ''
})
watch([employeeId, period], () => {
  amount.value = ''
  notice.value = ''
  error.value = ''
})

const confirming = ref(false)
const saving = ref(false)
const error = ref('')
const notice = ref('')

const parsed = computed(() => Number(String(amount.value ?? '').replace(/\s/g, '').replace(',', '.')))

function ask() {
  error.value = ''
  notice.value = ''
  if (!employeeId.value) {
    error.value = t('finance.payroll.payForm.noEmployee')
    return
  }
  // The currency comes from the person's month; paying before it loads would guess one.
  if (!row.value) return
  if (!(parsed.value > 0)) {
    error.value = t('finance.payroll.payForm.invalid')
    return
  }
  confirming.value = true
}

const payoutsRef = ref<{ refresh: () => Promise<unknown> } | null>(null)

async function pay() {
  saving.value = true
  try {
    await apiRequest('/api/finance/payroll/payouts', {
      method: 'POST',
      body: {
        period: period.value,
        employeeId: employeeId.value,
        currency: currency.value,
        amount: parsed.value,
        note: note.value.trim() || undefined
      }
    })
    notice.value = t('finance.payroll.payForm.done', { name: name.value, amount: money(parsed.value) })
    amount.value = ''
    note.value = ''
    confirming.value = false
    await Promise.all([refresh(), payoutsRef.value?.refresh()])
    emit('paid')
  } catch (err) {
    error.value = apiErrorMessage(err, t('finance.payroll.payout.failed'))
    confirming.value = false
  } finally {
    saving.value = false
  }
}

const FIELD = 'h-9 w-full rounded-md border bg-background px-2.5 text-sm outline-none focus:border-ring'
const LABEL = 'mb-1.5 block text-xs text-muted-foreground'
</script>

<template>
  <div>
    <section class="rounded-xl border bg-card">
      <header class="border-b px-5 py-3.5">
        <h2 class="text-sm font-medium">{{ t('finance.payroll.payForm.title') }}</h2>
        <p class="mt-1 text-xs text-muted-foreground">{{ t('finance.payroll.payForm.hint') }}</p>
      </header>

      <form class="grid gap-4 p-5 md:grid-cols-[2fr_1fr_1fr]" @submit.prevent="ask()">
        <label class="text-sm">
          <span :class="LABEL">{{ t('finance.common.employee') }}</span>
          <select v-model="employeeId" :class="FIELD">
            <option value="" disabled>{{ t('finance.payroll.payForm.choose') }}</option>
            <option v-for="option in props.employeeOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
        </label>
        <label class="text-sm">
          <span :class="LABEL">{{ t('finance.payroll.payForm.month') }}</span>
          <input v-model="period" type="month" :max="thisMonth" :class="FIELD" required>
        </label>
        <label class="text-sm">
          <span :class="LABEL">{{ t('finance.common.amount') }}, {{ currency }}</span>
          <input
            v-model="amount"
            type="number"
            min="0"
            step="any"
            inputmode="decimal"
            :class="FIELD"
            class="tabular-nums"
          >
        </label>

        <div v-if="employeeId" class="rounded-lg bg-secondary/50 px-4 py-3 text-sm md:col-span-3">
          <span v-if="pending && !row" class="text-muted-foreground">…</span>
          <template v-else-if="row">
            <span class="text-muted-foreground">{{ t('finance.payroll.person.net') }}:</span>
            <span class="ml-1 font-medium tabular-nums">{{ money(row.net) }}</span>
            <span class="mx-2 text-muted-foreground">·</span>
            <span class="text-muted-foreground">{{ t('finance.payroll.person.paid') }}:</span>
            <span class="ml-1 font-medium tabular-nums text-emerald-700 dark:text-emerald-400">{{ money(row.paid) }}</span>
            <span class="mx-2 text-muted-foreground">·</span>
            <span class="text-muted-foreground">{{ t('finance.payroll.person.remaining') }}:</span>
            <span class="ml-1 font-semibold tabular-nums" :class="row.remaining < 0 ? 'text-destructive' : ''">{{ money(row.remaining) }}</span>
            <button
              v-if="row.remaining > 0 && parsed !== row.remaining"
              type="button"
              class="ml-3 text-xs underline underline-offset-2"
              @click="amount = String(row.remaining)"
            >
              {{ t('finance.payroll.payForm.fillRemaining') }}
            </button>
          </template>
        </div>

        <label class="text-sm md:col-span-3">
          <span :class="LABEL">{{ t('finance.payroll.payForm.note') }}</span>
          <input v-model="note" maxlength="1000" :placeholder="t('finance.payroll.payForm.notePlaceholder')" :class="FIELD">
        </label>

        <p v-if="error" role="alert" class="text-sm text-destructive md:col-span-3">{{ error }}</p>
        <p v-if="notice" role="status" class="text-sm text-emerald-700 dark:text-emerald-400 md:col-span-3">{{ notice }}</p>

        <div class="md:col-span-3">
          <button
            type="submit"
            class="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60 sm:w-auto"
            :disabled="saving || (Boolean(employeeId) && !row)"
          >
            <Icon :name="saving ? 'lucide:loader-circle' : 'lucide:banknote'" class="size-4" :class="saving ? 'animate-spin' : ''" />
            {{ t('finance.payroll.payForm.submit') }}
          </button>
        </div>
      </form>
    </section>

    <PayrollPayouts
      v-if="employeeId"
      ref="payoutsRef"
      :period="period"
      :employee-id="employeeId"
      :can-manage="true"
      :own-only="true"
      show-empty
      @changed="refresh()"
    />

    <ConfirmDialog
      v-if="confirming"
      tone="neutral"
      :title="t('finance.payroll.payout.confirmTitle')"
      :message="t('finance.payroll.payForm.confirm', { name, amount: money(parsed), month: monthInline(period) })"
      :detail="row && parsed > row.remaining ? t('finance.payroll.payForm.moreThanLeft', { left: money(Math.max(row.remaining, 0)) }) : undefined"
      :confirm-label="t('finance.payroll.payForm.submit')"
      :pending="saving"
      @confirm="pay()"
      @cancel="confirming = false"
    />
  </div>
</template>

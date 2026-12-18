import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { activeLocale, formatInZone, formatMoney } from './locale'

export { formatMoney }

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Dates and times show in the store's own timezone (set by MerchantProvider; see lib/locale.ts).
export function formatTime(dateString: string | Date | null | undefined): string {
  return formatInZone(dateString, { hour: '2-digit', minute: '2-digit' })
}

export function formatDate(dateString: string | Date | null | undefined): string {
  return formatInZone(dateString, { year: 'numeric', month: 'short', day: 'numeric' })
}

export function formatDateTime(dateString: string | Date | null | undefined): string {
  return formatInZone(dateString, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function formatPhone(phone?: string | null): string {
  if (!phone) return "Unknown"
  if (phone.startsWith('+')) return phone
  const digits = phone.replace(/\D/g, '')
  if (!digits) return phone
  // A bare 10-digit number is a local Nepali mobile only for stores in Nepal.
  if (digits.length === 10 && activeLocale().country === 'Nepal') return `+977 ${digits}`
  if (digits.startsWith('977') && digits.length === 13) return `+977 ${digits.substring(3)}`
  return `+${digits}`
}

/** "just now", "5m ago", "3h ago", "2d ago", else a date. */
export function timeAgo(dateString: string | Date | null | undefined): string {
  if (!dateString) return ""
  let d = new Date(dateString)
  if (typeof dateString === 'string' && !dateString.includes('Z') && !dateString.includes('+')) {
    d = new Date(dateString + 'Z')
  }
  const sec = Math.round((Date.now() - d.getTime()) / 1000)
  if (sec < 45) return "just now"
  if (sec < 3600) return `${Math.round(sec / 60)}m ago`
  if (sec < 86400) return `${Math.round(sec / 3600)}h ago`
  if (sec < 7 * 86400) return `${Math.round(sec / 86400)}d ago`
  return formatDate(d)
}

/** Torcia's own subscription prices, which are in NPR. Store money uses formatMoney. */
export const formatNPR = (n: number | string | null | undefined) => formatMoney(n, 'NPR', 'en-IN')

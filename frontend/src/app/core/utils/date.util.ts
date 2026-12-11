const BUSINESS_TIME_ZONE = 'Europe/Madrid';
const BUSINESS_DATE_FORMATTER = new Intl.DateTimeFormat('sv-SE', {
  timeZone: BUSINESS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const ES_DATETIME_FORMATTER = new Intl.DateTimeFormat('es-ES', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: BUSINESS_TIME_ZONE,
});

const ES_DATE_FORMATTER = new Intl.DateTimeFormat('es-ES', {
  timeZone: BUSINESS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function formatBusinessDateEs(date: Date): string {
  return ES_DATE_FORMATTER.format(date);
}

/**
 * Devuelve la fecha de Madrid en formato `YYYY-MM-DD`.
 */
export function businessTodayIso(date = new Date()): string {
  return BUSINESS_DATE_FORMATTER.format(date);
}

/**
 * Formatea una marca temporal ISO a fecha y hora local española (`29/11/26, 7:05`).
 */
export function formatDateTimeEs(iso: string | null | undefined): string {
  if (!iso) {
    return '';
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return ES_DATETIME_FORMATTER.format(parsed);
}

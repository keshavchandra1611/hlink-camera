// The time zones the camera accepts (the same list its own web page offers), with their UTC offset.
// [value to send, offset like "+05:30"]
export const TIMEZONES: ReadonlyArray<readonly [string, string]> = [
  ['Etc/GMT-12', '-12:00'],
  ['Pacific/Apia', '-11:00'],
  ['Pacific/Honolulu', '-10:00'],
  ['America/Anchorage', '-09:00'],
  ['America/Los_Angeles', '-08:00'],
  ['America/Denver', '-07:00'],
  ['America/Tegucigalpa', '-07:00'],
  ['America/Phoenix', '-07:00'],
  ['America/Saskatchewan', '-06:00'],
  ['America/Mexico_City', '-06:00'],
  ['America/Chicago', '-06:00'],
  ['America/Costa_Rica', '-06:00'],
  ['America/Indianapolis', '-05:00'],
  ['America/New_York', '-05:00'],
  ['America/Bogota', '-05:00'],
  ['America/Caracas', '-04:30'],
  ['America/Santiago', '-04:00'],
  ['America/Montreal', '-04:00'],
  ['America/St_Johns', '-03:30'],
  ['America/Thule', '-03:00'],
  ['America/Buenos_Aires', '-03:00'],
  ['America/Sao_Paulo', '-03:00'],
  ['Atlantic/South_Georgia', '-02:00'],
  ['Atlantic/Cape_Verde', '-01:00'],
  ['Atlantic/Azores', '-01:00'],
  ['Europe/Dublin', '+00:00'],
  ['Africa/Casablanca', '+00:00'],
  ['Europe/Amsterdam', '+01:00'],
  ['Europe/Belgrade', '+01:00'],
  ['Europe/Brussels', '+01:00'],
  ['Europe/Warsaw', '+01:00'],
  ['Africa/Lagos', '+01:00'],
  ['Europe/Athens', '+02:00'],
  ['Europe/Bucharest', '+02:00'],
  ['Africa/Cairo', '+02:00'],
  ['Africa/Harare', '+02:00'],
  ['Europe/Helsinki', '+02:00'],
  ['Asia/Jerusalem', '+02:00'],
  ['Asia/Baghdad', '+03:00'],
  ['Asia/Kuwait', '+03:00'],
  ['Europe/Moscow', '+03:00'],
  ['Africa/Nairobi', '+03:00'],
  ['Asia/Tehran', '+03:30'],
  ['Asia/Dubai', '+04:00'],
  ['Asia/Baku', '+04:00'],
  ['Asia/Kabul', '+04:30'],
  ['Asia/Yekaterinburg', '+05:00'],
  ['Asia/Karachi', '+05:00'],
  ['Asia/Calcutta', '+05:30'],
  ['Asia/Katmandu', '+05:45'],
  ['Asia/Novosibirsk', '+06:00'],
  ['Asia/Dhaka', '+06:00'],
  ['Asia/Astana', '+06:00'],
  ['Asia/Rangoon', '+06:30'],
  ['Asia/Bangkok', '+07:00'],
  ['Asia/Krasnoyarsk', '+07:00'],
  ['Asia/Hong_Kong', '+08:00'],
  ['Asia/Irkutsk', '+08:00'],
  ['Asia/Kuala_Lumpur', '+08:00'],
  ['Australia/Perth', '+08:00'],
  ['Asia/Taipei', '+08:00'],
  ['Asia/Tokyo', '+09:00'],
  ['Asia/Seoul', '+09:00'],
  ['Asia/Yakutsk', '+09:00'],
  ['Australia/Adelaide', '+09:30'],
  ['Australia/Brisbane', '+10:00'],
  ['Australia/Sydney', '+10:00'],
  ['Pacific/Guam', '+10:00'],
  ['Australia/Hobart', '+10:00'],
  ['Asia/Vladivostok', '+10:00'],
  ['Asia/Magadan', '+11:00'],
  ['Pacific/Auckland', '+12:00'],
  ['Pacific/Fiji', '+12:00'],
  ['Pacific/Tongatapu', '+13:00'],
] as const;

/** "(UTC+05:30) Asia/Calcutta" */
export const timezoneLabel = ([value, offset]: readonly [string, string]): string => `(UTC${offset}) ${value.replace(/_/g, ' ')}`;

export const isKnownTimezone = (value: string): boolean => TIMEZONES.some(([v]) => v === value);

// Names this computer may report that the camera's list spells differently.
const ALIASES: Record<string, string> = { 'Asia/Kolkata': 'Asia/Calcutta', 'Asia/Yangon': 'Asia/Rangoon', 'Asia/Kathmandu': 'Asia/Katmandu' };

/**
 * The zone to preselect: this computer's own zone if the camera has it, otherwise the first zone with the
 * same UTC offset (in minutes, east positive), otherwise the first one in the list.
 */
export function suggestTimezone(offsetMinutes: number, zoneName?: string): string {
  const name = zoneName ? (ALIASES[zoneName] ?? zoneName) : '';
  if (name && isKnownTimezone(name)) return name;
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  const wanted = `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
  return (TIMEZONES.find(([, offset]) => offset === wanted) ?? TIMEZONES[0])[0];
}

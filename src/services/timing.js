const { DateTime, IANAZone } = require('luxon');
const { fail } = require('../http');
function localCandidate(date, time) {
  const [hour, minute] = time.split(':').map(Number);
  const local = date.set({ hour, minute, second: 0, millisecond: 0 });
  // A missing spring-forward time is skipped. A repeated time runs on its earlier offset.
  if (local.hour !== hour || local.minute !== minute) return null;
  return local.getPossibleOffsets().sort((a, b) => a.toMillis() - b.toMillis())[0];
}
function occurrence(schedule, after = new Date(), backwards = false) {
  const zone = schedule.timezone;
  if (!IANAZone.isValidZone(zone)) fail(400, 'Choose a valid IANA timezone.');
  if (schedule.type === 'one-time') {
    const chosen = DateTime.fromISO(schedule.sendAt, { zone });
    if (!chosen.isValid || !schedule.sendAt.includes('T')) fail(400, 'Invalid one-time date.');
    if (chosen.toFormat("yyyy-MM-dd'T'HH:mm") !== schedule.sendAt)
      fail(400, 'Choose an existing local date and time (YYYY-MM-DDTHH:mm).');
    const instant = localCandidate(chosen, chosen.toFormat('HH:mm')).toJSDate();
    if (!backwards && instant <= after) fail(400, 'Choose a future time.');
    return instant;
  }
  const today = DateTime.fromJSDate(after, { zone }).startOf('day');
  for (let offset = 0; offset <= 15; offset++) {
    const day = today.plus({ days: backwards ? -offset : offset });
    if (schedule.type === 'weekly' && !schedule.daysOfWeek.includes(day.weekday)) continue;
    const candidate = localCandidate(day, schedule.time);
    if (candidate && (backwards ? candidate.toMillis() <= +after : candidate.toMillis() > +after))
      return candidate.toJSDate();
  }
  fail(400, 'A weekday and valid local time are required.');
}
const localDay = (at, zone) => DateTime.fromJSDate(at, { zone }).toISODate();
module.exports = { occurrence, localDay };

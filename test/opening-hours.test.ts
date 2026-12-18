import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getOpeningStatus, parseOpeningHours } from '../src/opening-hours.ts';
import { validatePlaces } from '../src/places.ts';

function atIst(year: number, month: number, day: number, hour: number, minute: number): Date {
  const utcMs = Date.UTC(year, month - 1, day, hour, minute) - 330 * 60_000;
  return new Date(utcMs);
}

test('parses standard weekday and Saturday schedules', () => {
  const schedule = parseOpeningHours('Mo-Fr 09:00-17:00; Sa 09:00-14:00');
  assert.ok(schedule);

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 14, 10, 0)), {
    isOpen: true,
    text: 'Open · closes at 5 pm',
  });

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 19, 15, 0)), {
    isOpen: false,
    text: 'Closed · opens Monday at 9 am',
  });

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 20, 12, 0)), {
    isOpen: false,
    text: 'Closed · opens Monday at 9 am',
  });
});

test('shows the same closing time on both sides of a shift change', () => {
  const schedule = parseOpeningHours('Mo 09:00-12:00,12:00-17:00');
  assert.ok(schedule);

  const expected = { isOpen: true, text: 'Open · closes at 5 pm' };
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 14, 11, 59)), expected);
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 14, 12, 0)), expected);
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 14, 17, 0)), {
    isOpen: false,
    text: 'Closed · opens Monday at 9 am',
  });
});

test('follows overlapping shifts without shortening the period or skipping a break', () => {
  const schedule = parseOpeningHours('Mo 09:00-13:00,10:00-11:00,12:00-17:00,17:01-18:00');
  assert.ok(schedule);

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 14, 10, 30)), {
    isOpen: true,
    text: 'Open · closes at 5 pm',
  });
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 14, 17, 0)), {
    isOpen: false,
    text: 'Closed · opens at 5:01 pm',
  });
});

test('joins Sunday and Monday shifts at midnight', () => {
  const schedule = parseOpeningHours('Su 18:00-24:00; Mo 00:00-03:00');
  assert.ok(schedule);

  const expected = { isOpen: true, text: 'Open · closes at 3 am' };
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 20, 23, 59)), expected);
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 21, 0, 0)), expected);
});

test('extends an overnight shift into the next day across the Saturday to Sunday rollover', () => {
  const schedule = parseOpeningHours('Sa 22:00-02:00; Su 01:00-04:00,04:00-06:30');
  assert.ok(schedule);

  const expected = { isOpen: true, text: 'Open · closes at 6:30 am' };
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 19, 23, 0)), expected);
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 20, 0, 30)), expected);
});

test('names the closing day when more than 24 hours remain', () => {
  const schedule = parseOpeningHours('Mo-Fr 00:00-24:00; Sa 00:00-14:00');
  assert.ok(schedule);

  const statusAt = (day: number, hour: number, minute: number) =>
    getOpeningStatus(schedule, atIst(2026, 12, day, hour, minute)).text;
  assert.equal(statusAt(14, 10, 0), 'Open · closes Saturday at 2 pm');
  assert.equal(statusAt(18, 13, 59), 'Open · closes Saturday at 2 pm');
  assert.equal(statusAt(18, 14, 0), 'Open · closes at 2 pm');
  assert.equal(statusAt(18, 14, 1), 'Open · closes at 2 pm');
});

test('uses Sunday for a multi-day shift ending at Saturday midnight', () => {
  const schedule = parseOpeningHours('Mo-Sa 00:00-24:00');
  assert.ok(schedule);

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 14, 10, 0)), {
    isOpen: true,
    text: 'Open · closes Sunday at 12 am',
  });
});

test('recognises continuous weekly coverage even when each day has multiple shifts', () => {
  for (const hours of ['24/7', 'Mo-Su 00:00-12:00,12:00-24:00']) {
    const schedule = parseOpeningHours(hours);
    assert.ok(schedule);
    assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 14, 10, 0)), {
      isOpen: true,
      text: 'Open 24 hours',
    });
  }
});

test('handles afternoon breaks on the same day', () => {
  const schedule = parseOpeningHours('Mo-Fr 09:00-13:00, 14:30-17:30');
  assert.ok(schedule);

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 16, 13, 45)), {
    isOpen: false,
    text: 'Closed · opens at 2:30 pm',
  });

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 16, 15, 0)), {
    isOpen: true,
    text: 'Open · closes at 5:30 pm',
  });
});

test('handles overnight shifts past midnight', () => {
  const schedule = parseOpeningHours('Mo-Su 14:00-02:00');
  assert.ok(schedule);

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 15, 1, 0)), {
    isOpen: true,
    text: 'Open · closes at 2 am',
  });

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 15, 3, 0)), {
    isOpen: false,
    text: 'Closed · opens at 2 pm',
  });
});

test('always uses Indian Standard Time regardless of device timezone', () => {
  const schedule = parseOpeningHours('Mo-Fr 09:00-17:00');
  assert.ok(schedule);

  const savedTimezone = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    const utcTime = new Date('2026-12-16T04:30:00Z');
    assert.deepEqual(getOpeningStatus(schedule, utcTime), {
      isOpen: true,
      text: 'Open · closes at 5 pm',
    });
  } finally {
    if (savedTimezone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = savedTimezone;
    }
  }
});

test('rejects free-text and invalid opening_hours strings in validatePlaces', () => {
  assert.equal(parseOpeningHours('9 A.M. to 5 P.M on weekdays'), null);
  assert.equal(parseOpeningHours('Mo-Fr 25:00-17:00'), null);
  assert.equal(parseOpeningHours(''), null);

  const errors = validatePlaces({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          id: 'post-office',
          name: 'Post Office',
          category: 'services',
          opening_hours: '9 A.M. to 5 P.M on weekdays',
        },
        geometry: { type: 'Point', coordinates: [77.894051, 29.863784] },
      },
    ],
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /"post-office"/);
  assert.match(errors[0]!, /"opening_hours"/);
});
test('treats opening minute as open and closing minute as closed', () => {
  const schedule = parseOpeningHours('Mo-Fr 09:00-17:00');
  assert.ok(schedule);

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 16, 9, 0)), {
    isOpen: true,
    text: 'Open · closes at 5 pm',
  });

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 16, 17, 0)), {
    isOpen: false,
    text: 'Closed · opens Thursday at 9 am',
  });
});

test('handles 24:00 closing time at midnight boundary', () => {
  const schedule = parseOpeningHours('Mo-Su 08:30-24:00');
  assert.ok(schedule);

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 16, 23, 59)), {
    isOpen: true,
    text: 'Open · closes at 12 am',
  });

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 17, 0, 0)), {
    isOpen: false,
    text: 'Closed · opens at 8:30 am',
  });
});

test('supports wrap-around day ranges and comma-separated days', () => {
  const weekendWrap = parseOpeningHours('Sa-Mo 10:00-18:00');
  assert.ok(weekendWrap);

  // Monday 11:00 IST -> Open
  assert.equal(getOpeningStatus(weekendWrap, atIst(2026, 12, 14, 11, 0)).isOpen, true);
  // Tuesday 11:00 IST -> Closed until Saturday
  assert.deepEqual(getOpeningStatus(weekendWrap, atIst(2026, 12, 15, 11, 0)), {
    isOpen: false,
    text: 'Closed · opens Saturday at 10 am',
  });

  const alternateDays = parseOpeningHours('Mo,We,Fr 14:00-18:00');
  assert.ok(alternateDays);
  // Tuesday 15:00 IST -> Closed until Wednesday
  assert.deepEqual(getOpeningStatus(alternateDays, atIst(2026, 12, 15, 15, 0)), {
    isOpen: false,
    text: 'Closed · opens Wednesday at 2 pm',
  });
});

test('handles IST day rollover when browser timezone is still on the previous day', () => {
  const schedule = parseOpeningHours('Mo-Fr 09:00-17:00');
  assert.ok(schedule);

  const savedTimezone = process.env.TZ;
  try {
    // Sunday Dec 20, 2026 at 19:00 UTC = Monday Dec 21 at 00:30 IST (still Sunday 11:00 AM in LA)
    process.env.TZ = 'America/Los_Angeles';
    const sundayEveningUtc = new Date('2026-12-20T19:00:00Z');
    assert.deepEqual(getOpeningStatus(schedule, sundayEveningUtc), {
      isOpen: false,
      text: 'Closed · opens at 9 am',
    });
  } finally {
    if (savedTimezone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = savedTimezone;
    }
  }
  test('later rules replace earlier rules for the same day', () => {
  const schedule = parseOpeningHours('Mo-Su 09:00-17:00; Sa 09:00-14:00');
  assert.ok(schedule);

  // Saturday 26 Dec 2026 at 15:00 IST (09:30 UTC) is closed after 14:00
  const saturdayAfternoon = new Date('2026-12-26T09:30:00Z');
  assert.deepEqual(getOpeningStatus(schedule, saturdayAfternoon), {
    isOpen: false,
    text: 'Closed · opens Sunday at 9 am',
  });

  // Saturday 26 Dec 2026 at 13:00 IST (07:30 UTC) is open until 2 pm
  const saturdayMidday = new Date('2026-12-26T07:30:00Z');
  assert.deepEqual(getOpeningStatus(schedule, saturdayMidday), {
    isOpen: true,
    text: 'Open · closes at 2 pm',
  });
});
});

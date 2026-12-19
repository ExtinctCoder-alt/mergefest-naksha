import { isRealDateTime } from './events.ts';

const LATITUDE = 29.87;
const LONGITUDE = 77.89;
const radians = (degrees: number): number => degrees * Math.PI / 180;
const degrees = (radiansValue: number): number => radiansValue * 180 / Math.PI;
const circle = (angle: number): number => ((angle % 360) + 360) % 360;

export interface SunPosition {
  /** Degrees clockwise from geographic north. */
  azimuth: number;
  /** Degrees above the horizon, without atmospheric refraction. */
  elevation: number;
}

/** Solar position at Roorkee, using the NOAA/Meeus solar calculator equations. */
export function sunPosition(time: Date): SunPosition {
  const julianDay = time.getTime() / 86_400_000 + 2440587.5;
  const century = (julianDay - 2451545) / 36525;
  const meanLongitude = circle(280.46646 + century * (36000.76983 + 0.0003032 * century));
  const meanAnomaly = radians(357.52911 + century * (35999.05029 - 0.0001537 * century));
  const eccentricity = 0.016708634 - century * (0.000042037 + 0.0000001267 * century);
  const equationOfCentre = Math.sin(meanAnomaly) * (1.914602 - century * (0.004817 + 0.000014 * century))
    + Math.sin(2 * meanAnomaly) * (0.019993 - 0.000101 * century)
    + Math.sin(3 * meanAnomaly) * 0.000289;
  const omega = radians(125.04 - 1934.136 * century);
  const apparentLongitude = radians(meanLongitude + equationOfCentre - 0.00569 - 0.00478 * Math.sin(omega));
  const meanObliquity = 23 + (26 + (21.448 - century * (46.815 + century * (0.00059 - 0.001813 * century))) / 60) / 60;
  const obliquity = radians(meanObliquity + 0.00256 * Math.cos(omega));
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(apparentLongitude));

  // Equation of time: the difference between mean and apparent solar time.
  const y = Math.tan(obliquity / 2) ** 2;
  const longitude = radians(meanLongitude);
  const equationOfTime = 4 * degrees(
    y * Math.sin(2 * longitude) - 2 * eccentricity * Math.sin(meanAnomaly)
    + 4 * eccentricity * y * Math.sin(meanAnomaly) * Math.cos(2 * longitude)
    - y ** 2 * Math.sin(4 * longitude) / 2 - 1.25 * eccentricity ** 2 * Math.sin(2 * meanAnomaly),
  );
  // UTC plus the eastward longitude gives the local solar hour angle. This
  // deliberately does not depend on the visitor's local time zone.
  const utcMinutes = (time.getTime() / 60_000 % 1440 + 1440) % 1440;
  const hourAngle = radians(circle((utcMinutes + equationOfTime + 4 * LONGITUDE) / 4) - 180);
  const latitude = radians(LATITUDE);
  const east = -Math.cos(declination) * Math.sin(hourAngle);
  const north = Math.cos(latitude) * Math.sin(declination)
    - Math.sin(latitude) * Math.cos(declination) * Math.cos(hourAngle);
  const up = Math.sin(latitude) * Math.sin(declination)
    + Math.cos(latitude) * Math.cos(declination) * Math.cos(hourAngle);
  return {
    azimuth: circle(degrees(Math.atan2(east, north))),
    elevation: degrees(Math.atan2(up, Math.hypot(east, north))),
  };
}

/** Preview a fixed local time in Roorkee (IST), regardless of browser time zone. */
export function previewTimeFrom(search: string): number | null {
  const time = new URLSearchParams(search).get('time');
  if (time === null || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(time)) return null;
  const withOffset = `${time}+05:30`;
  return isRealDateTime(withOffset) ? Date.parse(withOffset) : null;
}

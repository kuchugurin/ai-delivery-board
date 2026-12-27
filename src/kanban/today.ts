// What day it is. A page stays open over midnight, and what depends on the day has to follow it: the line of today, how many dates are late.
//
// WHOSE DAY. The rules are asked on the server and count days by its clock. A board from a folder has the clock of this computer; a server that serves an
// organisation says in which zone it counts, and a person in another one sees the same day as their team.
import { useEffect, useState } from 'react';
import { localIso } from '../domain/board';

/** The day in this zone; that of this computer when none is said, or when the browser does not know it. */
export function dayIn(zone: string | undefined, now: Date = new Date()): string {
  if (zone !== undefined) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
      const of = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
      return `${of('year')}-${of('month')}-${of('day')}`;
    } catch {
      /* a zone this browser has never heard of */
    }
  }
  return localIso(now).slice(0, 10);
}

/** Looked at from time to time: a timer set for midnight would be late after the computer has slept. */
const LOOK_MS = 30_000;

export function useToday(zone: string | undefined): string {
  const [day, setDay] = useState(() => dayIn(zone));
  useEffect(() => {
    const look = () => setDay(dayIn(zone));
    look();
    const timer = window.setInterval(look, LOOK_MS);
    window.addEventListener('focus', look);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', look);
    };
  }, [zone]);
  return day;
}

/** This moment for the rules, on the day that is shown: a window that is open over midnight goes on with the day it was opened on. */
export const momentOn = (today: string): string => today + localIso(new Date()).slice(10);

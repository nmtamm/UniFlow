import { describe, expect, it } from 'vitest';
import { parseTaskSpotlightIds, parseTaskSpotlightSource, taskBoardSpotlightHref } from './task';

describe('taskBoardSpotlightHref', () => {
  it('names the tasks to mark and where the person came from', () => {
    expect(taskBoardSpotlightHref([4, 9], 'reminders')).toBe(
      '/tasks?spotlight=4%2C9&spotlightFrom=reminders',
    );
    expect(taskBoardSpotlightHref([7], 'calendar')).toBe(
      '/tasks?spotlight=7&spotlightFrom=calendar',
    );
  });

  it('drops repeats and ids that are not tasks', () => {
    expect(taskBoardSpotlightHref([4, 4, 0, -2, Number.NaN, 9], 'calendar')).toBe(
      '/tasks?spotlight=4%2C9&spotlightFrom=calendar',
    );
  });

  it('opens the plain board when there is nothing to mark', () => {
    expect(taskBoardSpotlightHref([], 'reminders')).toBe('/tasks');
    expect(taskBoardSpotlightHref([0], 'reminders')).toBe('/tasks');
  });
});

describe('parseTaskSpotlightIds', () => {
  it('reads the ids back out of the link', () => {
    expect(parseTaskSpotlightIds('4,9')).toEqual([4, 9]);
    expect(parseTaskSpotlightIds(' 4 , 9 ')).toEqual([4, 9]);
  });

  it('ignores a missing or unusable value', () => {
    expect(parseTaskSpotlightIds(null)).toEqual([]);
    expect(parseTaskSpotlightIds('')).toEqual([]);
    expect(parseTaskSpotlightIds('all,4.5,-1')).toEqual([]);
  });
});

describe('parseTaskSpotlightSource', () => {
  it('keeps a known source and falls back to reminders', () => {
    expect(parseTaskSpotlightSource('calendar')).toBe('calendar');
    expect(parseTaskSpotlightSource('reminders')).toBe('reminders');
    expect(parseTaskSpotlightSource('somewhere-else')).toBe('reminders');
    expect(parseTaskSpotlightSource(null)).toBe('reminders');
  });
});

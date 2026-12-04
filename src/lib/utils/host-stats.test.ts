import { describe, it, expect } from 'vitest';
import {
	computeSeasonStats,
	RACE_STALL_STEP,
	raceFinishPoints,
	raceLaneHeights,
	raceStandingsAt,
	raceWeeks,
	weekFade,
	type RaceWeek,
	type StatsPick
} from './host-stats';

let nextId = 0;
const pick = (overrides: Partial<StatsPick>): StatsPick => ({
	id: `pick-${nextId++}`,
	person: 'Hank',
	week: 8,
	type: 'spreads',
	homeTeam: 'chiefs',
	awayTeam: 'bills',
	homeTeamScore: null,
	awayTeamScore: null,
	pickTeam: 'chiefs',
	pickTotalType: null,
	pickScore: -3.5,
	winner: null,
	push: null,
	gameDate: '2026-11-01T18:00:00Z',
	createdAt: '2026-10-30T15:00:00Z',
	...overrides
});

const won = { winner: 1, push: 0 };
const lost = { winner: 0, push: 0 };
const pushed = { winner: 0, push: 1 };

// through week 8: Big Cat 2–0, PFT 1–1, Hank 0–2
const season = [
	pick({ person: 'Big Cat', ...won }),
	pick({ person: 'Big Cat', ...won }),
	pick({ person: 'PFT', ...won }),
	pick({ person: 'PFT', ...lost }),
	pick({ person: 'Hank', ...lost }),
	pick({ person: 'Hank', ...lost })
];

describe('weekFade', () => {
	it('fades whoever is last on the season among the hosts playing this week', () => {
		const weekPicks = ['Big Cat', 'PFT', 'Hank'].map((person) => pick({ person, week: 9 }));
		const { playing, fade } = weekFade(computeSeasonStats([...season, ...weekPicks]), weekPicks);

		expect(playing.map((host) => host.person)).toEqual(['Big Cat', 'PFT', 'Hank']);
		expect(fade?.person).toBe('Hank');
	});

	it('leaves out a host sitting the week out, so the next one up is the fade', () => {
		const weekPicks = ['Big Cat', 'PFT'].map((person) => pick({ person, week: 9 }));
		const { playing, fade } = weekFade(computeSeasonStats([...season, ...weekPicks]), weekPicks);

		expect(playing.map((host) => host.person)).toEqual(['Big Cat', 'PFT']);
		expect(fade?.person).toBe('PFT');
	});

	it('has no fade until last place has a win or a loss', () => {
		// week 1: nobody has a record yet
		const weekOne = ['Big Cat', 'Hank'].map((person) => pick({ person, week: 1 }));
		expect(weekFade(computeSeasonStats(weekOne), weekOne).fade).toBeNull();

		// a host with nothing but a push isn't fade material either
		const pushOnly = [
			pick({ person: 'Hank', week: 1, ...pushed }),
			pick({ person: 'Hank', week: 2 })
		];
		expect(weekFade(computeSeasonStats(pushOnly), [pushOnly[1]]).fade).toBeNull();
	});

	it('has nobody playing when the week has no picks', () => {
		expect(weekFade(computeSeasonStats(season), [])).toEqual({ playing: [], fade: null });
	});

	it('still lists who is playing but marks no fade in a week the admin set to no fade', () => {
		const weekPicks = ['Big Cat', 'PFT', 'Hank'].map((person) => pick({ person, week: 9 }));
		const { playing, fade } = weekFade(computeSeasonStats([...season, ...weekPicks]), weekPicks, {
			callFade: false
		});

		expect(playing.map((host) => host.person)).toEqual(['Big Cat', 'PFT', 'Hank']);
		expect(fade).toBeNull();
	});
});

describe('raceWeeks', () => {
	it('keeps a running record, one entry per week, oldest first', () => {
		const weeks = raceWeeks([
			pick({ week: 2, ...lost }),
			pick({ week: 1, ...won }),
			pick({ week: 1, ...won }),
			pick({ week: 2, ...pushed })
		]);

		expect(weeks).toEqual([
			{ week: 1, record: { wins: 2, losses: 0, pushes: 0 }, points: 2 },
			{ week: 2, record: { wins: 2, losses: 1, pushes: 1 }, points: 2.5 }
		]);
	});

	it('leaves out ungraded picks, and a week with nothing graded yet', () => {
		const weeks = raceWeeks([
			pick({ week: 1, ...won }),
			pick({ week: 1, winner: null }),
			pick({ week: 2, winner: null })
		]);

		expect(weeks).toEqual([{ week: 1, record: { wins: 1, losses: 0, pushes: 0 }, points: 1 }]);
	});

	it('skips a week the host sat out without shifting the later weeks', () => {
		const weeks = raceWeeks([pick({ week: 1, ...won }), pick({ week: 3, ...lost })]);

		expect(weeks.map((entry) => entry.week)).toEqual([1, 3]);
		expect(weeks[1].record).toEqual({ wins: 1, losses: 1, pushes: 0 });
	});

	it('stops at week 18 - playoff picks are not part of the race', () => {
		const weeks = raceWeeks([pick({ week: 18, ...won }), pick({ week: 19, ...won })]);

		expect(weeks).toEqual([{ week: 18, record: { wins: 1, losses: 0, pushes: 0 }, points: 1 }]);
	});
});

describe('raceStandingsAt', () => {
	const raceWeek = (week: number, wins: number, losses: number, pushes = 0): RaceWeek => ({
		week,
		record: { wins, losses, pushes },
		points: wins + pushes * 0.5
	});

	// PFT leads after week 1, Hank takes over in week 2
	const hosts = [
		{ person: 'PFT', weeks: [raceWeek(1, 2, 0), raceWeek(2, 2, 2)] },
		{ person: 'Hank', weeks: [raceWeek(1, 1, 1), raceWeek(2, 3, 1)] }
	];

	it('ranks hosts by where they stood after the week asked about', () => {
		expect(raceStandingsAt(hosts, 1).map((host) => [host.person, host.points])).toEqual([
			['PFT', 2],
			['Hank', 1]
		]);
		expect(raceStandingsAt(hosts, 2).map((host) => [host.person, host.points])).toEqual([
			['Hank', 3],
			['PFT', 2]
		]);
	});

	it('carries a record forward through a week the host sat out', () => {
		const [standing] = raceStandingsAt([{ person: 'Max', weeks: [raceWeek(1, 1, 1)] }], 4);

		expect(standing.current.week).toBe(1);
		expect(standing.record).toEqual({ wins: 1, losses: 1, pushes: 0 });
	});

	it("leaves out a host who hadn't had a pick graded yet", () => {
		const withGuest = [...hosts, { person: 'Memes', weeks: [raceWeek(2, 2, 0)] }];

		expect(raceStandingsAt(withGuest, 1).map((host) => host.person)).toEqual(['PFT', 'Hank']);
	});

	it('gives hosts with the same points the same rank, fewest losses first', () => {
		const tied = [
			{ person: 'Zach', weeks: [raceWeek(3, 3, 3)] },
			{ person: 'Big Cat', weeks: [raceWeek(3, 3, 2)] },
			{ person: 'Memes', weeks: [raceWeek(3, 2, 4)] }
		];

		expect(raceStandingsAt(tied, 3).map((host) => [host.person, host.rank])).toEqual([
			['Big Cat', 1],
			['Zach', 1],
			['Memes', 3]
		]);
	});
});

describe('raceFinishPoints', () => {
	it('puts the leader raceWeek/18 of the way to the finish line', () => {
		expect(17 / raceFinishPoints(17, 12)).toBeCloseTo(12 / 18);
		expect(raceFinishPoints(25, 18)).toBe(25);
	});

	it('still gives the track a length when the leader has no points', () => {
		expect(raceFinishPoints(0, 1)).toBe(18);
	});

	it('treats a week past 18 as week 18', () => {
		expect(raceFinishPoints(25, 20)).toBe(25);
	});
});

describe('raceLaneHeights', () => {
	const weeksWithPoints = (points: number[]) => points.map((p, i) => ({ week: i + 1, points: p }));
	const stepsOf = (heights: number[]) => heights.map((h, i) => h - (i === 0 ? 0 : heights[i - 1]));

	it('climbs one 18th of the lane a week when every week has a win', () => {
		const heights = raceLaneHeights(weeksWithPoints([1, 2, 3]));

		[1, 2, 3].forEach((week, i) => expect(heights[i]).toBeCloseTo(week / 18));
	});

	it('gives a winless week RACE_STALL_STEP and keeps the newest dot at week/18', () => {
		const heights = raceLaneHeights(weeksWithPoints([1, 2, 2, 3, 4, 5]));

		expect(stepsOf(heights)[2]).toBeCloseTo(RACE_STALL_STEP);
		expect(heights[5]).toBeCloseTo(6 / 18);
		// the room comes out of the winning weeks
		expect(stepsOf(heights)[0]).toBeLessThan(1 / 18);
	});

	it('counts a winless first week as stalled at the start line', () => {
		const heights = raceLaneHeights(weeksWithPoints([0, 1]));

		expect(heights[0]).toBeGreaterThan(1 / 18);
		expect(heights[1]).toBeCloseTo(2 / 18);
	});

	it('leaves winning weeks a fifth of the climb when winless weeks would need it all', () => {
		const heights = raceLaneHeights(weeksWithPoints([0, 0, 0, 1]));

		expect(stepsOf(heights)[3]).toBeCloseTo((4 / 18) * 0.2);
		expect(heights[3]).toBeCloseTo(4 / 18);
	});

	it('spreads a lane of nothing but winless weeks evenly', () => {
		const heights = raceLaneHeights(weeksWithPoints([0, 0]));

		expect(heights[0]).toBeCloseTo(1 / 18);
		expect(heights[1]).toBeCloseTo(2 / 18);
	});

	it('leaves a winless week after weeks off at its own height', () => {
		const heights = raceLaneHeights([
			{ week: 1, points: 1 },
			{ week: 5, points: 1 }
		]);

		expect(heights[0]).toBeCloseTo(1 / 18);
		expect(heights[1]).toBeCloseTo(5 / 18);
	});
});

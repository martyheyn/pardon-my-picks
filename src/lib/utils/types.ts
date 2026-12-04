import type { $Enums, Prisma } from '$lib/generated/prisma/browser';
import type { RaceWeek } from './host-stats';

export type Alert = {
	text: string | undefined;
	alertType: 'error' | 'success' | undefined;
};

// the parts of a user that may reach the browser - build it with toPublicUser in utils/helpers.ts.
// Never the whole User row: load data ends up in __data.json, readable by anyone who can load the
// page, and the row has the password hash and reset token. email is null unless it's your own account
export type PublicUser = {
	id: string;
	username: string;
	avatar: string | null;
	email: string | null;
};

// one host's lane in the race, as api/race-results sends it
export type RaceHost = {
	person: string;
	displayName: string;
	avatar: string;
	// their host page for that season
	href: string;
	// the horse image, or null for a host without one (they race as their avatar)
	horse: string | null;
	// their lane's line
	color: string;
	weeks: RaceWeek[];
};

export type RaceSeason = {
	year: number;
	hosts: RaceHost[];
};

// a page's link preview tags (og/twitter), rendered by the root layout
export type PageMeta = {
	title: string;
	description: string;
	url: string;
	image: {
		url: string;
		width: number;
		height: number;
		alt: string;
	};
};

export const picksWithTaisAndFades = {
	include: {
		tail: true,
		fade: true
	}
} satisfies Prisma.PickDefaultArgs;
export type PicksWithTailsAndFades = Prisma.PickGetPayload<typeof picksWithTaisAndFades>;

export type PickByPerson = {
	[key: string]: PicksWithTailsAndFades[];
};

// one game's spread and total, built from ESPN by espnEventToOdds in utils/espn.ts
export type Odds = {
	// the board's row id - espnEventToOdds starts it as the event id, /api/odds swaps in a random one
	id: string;
	// ESPN's event id, saved on the pick as gameId
	gameId: string;
	home_team: string;
	away_team: string;
	// UTC ISO string
	commence_time: string;
	markets: {
		key: 'spreads' | 'totals';
		outcomes: {
			// the user's saved pick on this outcome, '' when there isn't one
			id: string;
			// a team's full name for spreads, 'Over' or 'Under' for totals
			name: string;
			point: number;
		}[];
	}[];
};

export type PickData = {
	id: string;
	gameId?: string | null;
	show: string;
	type: string;
	description: string;
	homeTeam: $Enums.NFLTeam;
	awayTeam: $Enums.NFLTeam;
	pickTeam: $Enums.NFLTeam | null;
	pickTotalType?: 'over' | 'under' | null;
	pickScore?: number;
	gameDate?: Date | string | null;
	winner?: number | null;
	push?: number | null;
	marked: boolean;
};

export type AddPickForm = {
	id: string;
	gameId: string;
	type: string;
	pickName: string;
};

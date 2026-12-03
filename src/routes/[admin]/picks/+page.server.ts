import { prisma } from '$lib/server/prisma';
import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { generateSecureRandomString } from '$lib/utils/helpers';
import type { $Enums } from '$lib/generated/prisma/client';

import { fullNameToMascot, mascotToFullName } from '$lib/utils/matching-format';

import { CURRENT_YEAR } from '$env/static/private';
import {
	getCurrentWeek,
	getWeekDates,
	isOnThanksgiving,
	thanksgivingWeek
} from '$lib/utils/nfl-week';
import { espnWeekDateRange, fetchEspnEvents, type EspnEvent } from '$lib/utils/espn';

// the fields the pick-creation flow needs from an ESPN game
type GameInfo = {
	id: string;
	home_team: string;
	away_team: string;
	commence_time: string;
	completed?: boolean;
};

const PickDataObjectSchema = z.object({
	person: z.string(),
	type: z.enum(['spreads', 'totals']),
	pickTeam: z.custom<$Enums.NFLTeam>().optional(),
	pickScore: z.number().optional(),
	pickTotalType: z.enum(['over', 'under']).optional(),
	// the only special bet entered here - every other kind is set by hand in the database
	specialBet: z.literal('thanksgiving').optional()
});

// // Define the schema for an array of PickData objects
const PickDataSchema = z.array(PickDataObjectSchema);

export const load: PageServerLoad = async ({ locals }: { locals: App.Locals }) => {
	const { user } = locals;

	if (!user) {
		throw redirect(303, '/');
	}

	if (user.role !== 'admin') {
		throw redirect(303, '/');
	}

	const season = Number(CURRENT_YEAR);
	const currentWeek = getCurrentWeek(season);

	return {
		user: user ? true : false,
		// defaults for the form's date range - the same Wednesday-to-Wednesday window pickem's odds use
		weekDates: getWeekDates(season, currentWeek),
		// adds each host's third pick, on a Thanksgiving game, to the form
		isThanksgivingWeek: currentWeek === thanksgivingWeek(season)
	};
};

export const actions: Actions = {
	addPicks: async (event) => {
		// throw error if user is not logged in
		const { user } = event.locals;
		if (!user) {
			return fail(401, {
				message: 'Unauthorized brah!!',
				success: false
			});
		}

		if (user.role !== 'admin') {
			return fail(403, {
				message: 'Forbidden',
				success: false
			});
		}

		// get all the user input, or only one input at a time?
		const formData = await event.request.formData();

		const commenceTimeFromRaw = formData.getAll('commenceTimeFrom').toString();
		const commenceTimeToRaw = formData.getAll('commenceTimeTo').toString();
		// worked out once, so every pick in this batch lands in the same week
		const currentWeek = getCurrentWeek(Number(CURRENT_YEAR));

		const person = formData.getAll('person') as string[];
		const type = formData.getAll('betType') as string[];
		const teamNames = formData.getAll('teamName') as string[];
		const overUnders = formData.getAll('overUnder') as string[];
		const points = formData.getAll('points') as string[];
		const specialBets = formData.getAll('specialBet') as string[];

		// Build array of objects
		const picks = teamNames.map((team, i) => ({
			person: person[i],
			type: type[i],
			pickTeam: fullNameToMascot[team] as $Enums.NFLTeam,
			// only a total keeps its over/under - the Thanksgiving row can switch between the two
			pickTotalType: type[i] === 'totals' && overUnders[i] !== '' ? overUnders[i] : undefined,
			pickScore: parseFloat(points[i]),
			specialBet: specialBets[i] !== '' ? specialBets[i] : undefined
		}));

		// rows where no team was chosen are personas sitting out that bet this week
		const filledPicks = picks.filter((pick) => pick.pickTeam);
		console.log('filledPicks', filledPicks);

		const totalMissingOverUnder = filledPicks.find(
			(pick) => pick.type === 'totals' && !pick.pickTotalType
		);
		if (totalMissingOverUnder) {
			return fail(400, {
				message: `Choose over or under for ${totalMissingOverUnder.person}'s total`,
				success: false
			});
		}

		if (
			currentWeek !== thanksgivingWeek(Number(CURRENT_YEAR)) &&
			filledPicks.some((pick) => pick.specialBet === 'thanksgiving')
		) {
			return fail(400, {
				message: 'Thanksgiving picks can only be made Thanksgiving week',
				success: false
			});
		}

		// Validate the data using Zod
		try {
			const result = PickDataSchema.safeParse(filledPicks);
			if (!result.success) {
				return fail(400, {
					message: result.error.toString(),
					success: false
				});
			}

			// ESPN's schedule, the same feed scripts/mark-games.js grades from. It keeps games after
			// kickoff, so picks can still be entered for a game already in progress
			const espnEvents = await fetchEspnEvents(
				espnWeekDateRange({ start: commenceTimeFromRaw, end: commenceTimeToRaw })
			);

			const findEspnGameForTeam = (events: EspnEvent[], team: string): GameInfo | null => {
				const event = events.find((e) =>
					e.competitions[0]?.competitors.some((c) => fullNameToMascot[c.team.displayName] === team)
				);
				if (!event) return null;

				const home = event.competitions[0].competitors.find((c) => c.homeAway === 'home');
				const away = event.competitions[0].competitors.find((c) => c.homeAway === 'away');
				if (!home || !away) return null;

				return {
					id: event.id,
					home_team: home.team.displayName,
					away_team: away.team.displayName,
					commence_time: event.date,
					completed: event.competitions[0].status?.type?.completed ?? false
				};
			};

			// every game is looked up and checked before anything is saved, so a bad row near the
			// bottom doesn't leave the hosts above it saved - resubmitting would duplicate them
			const picksWithGames: { pick: (typeof filledPicks)[number]; gameOdds: GameInfo }[] = [];
			for (const pick of filledPicks) {
				const gameOdds = findEspnGameForTeam(espnEvents, pick.pickTeam as string);

				if (!gameOdds) {
					return fail(400, {
						message: 'Could not find this game in the ESPN schedule',
						success: false
					});
				}

				if (gameOdds.completed) {
					return fail(400, { message: 'Game has already finished', success: false });
				}

				// the Thanksgiving pick is the third one, on top of the usual Sunday two, so it has
				// to be on a Thursday game
				if (
					pick.specialBet === 'thanksgiving' &&
					!isOnThanksgiving(Number(CURRENT_YEAR), new Date(gameOdds.commence_time))
				) {
					return fail(400, {
						message: `${pick.person}'s Thanksgiving pick (${mascotToFullName[pick.pickTeam]}) isn't on a Thanksgiving game`,
						success: false
					});
				}

				picksWithGames.push({ pick, gameOdds });
			}

			try {
				for (const { pick, gameOdds } of picksWithGames) {
					let description;
					if (pick.type === 'spreads') {
						description = `${mascotToFullName[pick.pickTeam]} ${
							pick.pickScore > 0 ? `+${pick.pickScore}` : pick.pickScore
						}`;
					} else {
						// pickTotalType is always set for totals bets - totals without one were turned away above
						const totalType = pick.pickTotalType as string;
						description = `${gameOdds.home_team} vs ${gameOdds.away_team} ${totalType
							.charAt(0)
							.toUpperCase()}${totalType.slice(1)} ${pick.pickScore}`;
					}

					// commence_time is already UTC (both the-odds-api and ESPN send a trailing Z) and
					// game_date is timestamptz, so store it as-is - shifting by the server's timezone
					// offset makes the saved kickoff depend on which machine runs this action
					const gameDate = new Date(gameOdds.commence_time);

					await prisma.pick.create({
						data: {
							id: generateSecureRandomString(18),
							gameId: gameOdds.id,
							year: parseInt(CURRENT_YEAR),
							show: 'PMT',
							week: currentWeek,
							person: pick.person,
							type: pick.type,
							description: description,
							league: 'NFL',
							homeTeam: fullNameToMascot[gameOdds.home_team] as $Enums.NFLTeam,
							awayTeam: fullNameToMascot[gameOdds.away_team] as $Enums.NFLTeam,
							isLive: false,
							completed: false,
							marked: false,
							pickTeam: pick.pickTotalType ? null : pick?.pickTeam,
							pickTotalType: pick.pickTotalType ? (pick?.pickTotalType as $Enums.TotalType) : null,
							pickScore: pick.pickScore,
							gameDate: gameDate,
							private: false,
							userId: null,
							barstoolEmployee: true,
							pmtPersona: true,
							specialBet: pick.specialBet ?? null
						}
					});
				}

				return {
					message: 'You have made this weeks picks! Good luck and godspeed',
					success: true
				};
			} catch (error) {
				console.error('error', error);
				return fail(500, { message: 'Error making picks', success: false });
			}
		} catch (error) {
			console.error('error', error);

			if (error instanceof z.ZodError) {
				return fail(400, {
					message: error.errors.toString(),
					success: false
				});
			}
			return fail(500, {
				message: 'Sorry, there was an error making your picks',
				success: false
			});
		}
	}
};

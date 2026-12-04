import { json } from '@sveltejs/kit';
import { CURRENT_YEAR } from '$env/static/private';
import { prisma } from '$lib/server/prisma';
import { hostPath, resolveHosts } from '$lib/config/hosts';
import { personaAvatarPath } from '$lib/utils/matching-format';
import { RACE_FINISH_WEEK, raceWeeks } from '$lib/utils/host-stats';
import type { RaceSeason } from '$lib/utils/types';

// lane color for a host without a horse
const NO_HORSE_COLOR = '#9A948A';

// the whole regular season's race for one year. The week being looked at is picked out in the
// browser, so moving between weeks never asks again
export async function GET({ url }: { url: URL }) {
	const year = Number(url.searchParams.get('year'));
	if (!Number.isInteger(year) || year <= 0) {
		return new Response('Invalid query', { status: 400 });
	}

	try {
		// graded host picks only, with the same host filters as the week page and host pages
		const picks = await prisma.pick.findMany({
			where: {
				year,
				pmtPersona: true,
				barstoolEmployee: true,
				winner: { not: null },
				week: { lte: RACE_FINISH_WEEK }
			},
			select: { person: true, week: true, winner: true, push: true }
		});

		const picksByPerson = new Map<string, typeof picks>();
		for (const pick of picks) {
			const personPicks = picksByPerson.get(pick.person) ?? [];
			personPicks.push(pick);
			picksByPerson.set(pick.person, personPicks);
		}

		const season = { year, isCurrent: year === Number(CURRENT_YEAR) };

		const race: RaceSeason = {
			year,
			hosts: resolveHosts([...picksByPerson.keys()]).map((host) => ({
				person: host.person,
				displayName: host.displayName,
				avatar: personaAvatarPath(host.person),
				href: hostPath(host.slug, season),
				horse: host.horse ? `/horses/horse-${host.horse.number}.svg` : null,
				color: host.horse?.color ?? NO_HORSE_COLOR,
				weeks: raceWeeks(picksByPerson.get(host.person) ?? [])
			}))
		};

		return json(race);
	} catch (error) {
		console.error('Error fetching race results:', error);
		return json({ message: 'Error fetching race results' }, { status: 500 });
	}
}
